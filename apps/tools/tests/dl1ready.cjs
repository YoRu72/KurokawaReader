// DL1-A: a downloaded episode opens from its row, and a «ready to watch» strip sits at the top of a download's page
// (Android faked, made-up names only, nothing real reached). Checked: the strip is the page's first card, above the
// torrent's details; it offers the next finished episode not yet watched (Episode 2 when Episode 1 was watched), its raw
// file name small, a chevron; «3 episodes ready» lists the finished ones; a tap on the strip, on a finished row and Enter
// on a focused row each open that file once (through the same path as ▶, which follows «Watch videos with»); a row's own
// buttons and box do not play; an unfinished row has no action; a single-video torrent shows its own name; nothing
// finished → no strip; the page's header has the download's ⋮ menu beside Close, 8 px or more apart.
// node tests/dl1ready.cjs [en|ar] [--pc] [--light] [--shots <dir>]   (dark, the reference theme, unless --light)
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ogg': 'audio/ogg' };
const serve = (root) => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(root, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const args = process.argv.slice(2); const lang = args.find((a) => a === 'en' || a === 'ar') || 'en'; const pc = args.includes('--pc'); const theme = args.includes('--light') ? 'light' : 'dark';
const shotDir = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null; if (shotDir) fs.mkdirSync(shotDir, { recursive: true });
let fails = 0; const check = (what, ok, x) => { console.log(ok ? 'ok  ' : 'FAIL', what, ok ? '' : JSON.stringify(x ?? '').slice(0, 300)); if (!ok) fails++; };
const SHOW = 'Made Up Show';
const epName = (n) => `${SHOW} - ${String(n).padStart(2, '0')} [1080p].mkv`;
const tasks = {
  multi: { id: 'm', kind: 'torrent', name: SHOW, state: 'downloading', done: 3e9, total: 12e9, downSpeed: 2e6, upSpeed: 0, peers: 4, seeds: 9,
    files: Array.from({ length: 12 }, (_, i) => ({ index: i, path: `${SHOW}/${epName(i + 1)}`, size: 1e9, done: i < 3 ? 1e9 : i === 3 ? 4e8 : 0, priority: 1 })).concat([{ index: 12, path: `${SHOW}/notes.txt`, size: 1e3, done: 1e3, priority: 1 }]) },
  single: { id: 's', kind: 'torrent', name: 'Invented Film (2031) [1080p].mkv', state: 'paused', done: 2e9, total: 2e9, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Invented Film (2031) [1080p].mkv', size: 2e9, done: 2e9, priority: 1 }] },
  none: { id: 'n', kind: 'torrent', name: 'Another Made Up', state: 'downloading', done: 1e8, total: 2e9, downSpeed: 1e6, upSpeed: 0, files: [{ index: 0, path: 'Another Made Up/Another Made Up - 01.mkv', size: 1e9, done: 1e8, priority: 1 }, { index: 1, path: 'Another Made Up/Another Made Up - 02.mkv', size: 1e9, done: 0, priority: 1 }] },
};
(async () => {
  const web = serve(DIST).listen(0); const port = web.address().port;
  const br = await chromium.launch();
  const sizes = pc ? [[1280, 800, 'pc']] : [[412, 900, 'phone412'], [320, 700, 'phone320']];
  for (const [w, hgt, tag] of sizes) {
    const p = await br.newPage({ viewport: { width: w, height: hgt }, colorScheme: theme });
    const errors = []; p.on('pageerror', (e) => errors.push(e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' ')));
    await p.addInitScript(({ lang, tasks, pc, theme, mem }) => {
      localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.player.memory', JSON.stringify(mem));
      // (playTaskFile's first step for a file whole on disk is the plugin's localUrl for its path: recorded — one per open —, nothing played.)
      localStorage.setItem('kt.settings', JSON.stringify({ playerWith: 'external', uiMode: theme }));
      const listeners = {}; window.__calls = [];
      const all = Object.values(tasks).map((x) => ({ ...x, source: { magnet: 'magnet:?xt=urn:btih:' + x.id.repeat(40) }, dir: '/sdcard/Download', addedAt: Date.now() - 9e5, engine: 'native' }));
      const api = {
        addListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return Promise.resolve({ remove() {} }); },
        list: async () => ({ tasks: all }),
        setFiles: async (o) => { window.__calls.push(['setFiles', o.priorities.join('')]); },
        torrentDetail: async () => ({ seeds: 1, peersConnected: 1, seedsInSwarm: 1, peersInSwarm: 1, ratio: 0, limitDown: 0, limitUp: 0, peers: [], trackers: [] }),
      };
      const plugin = new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async (o) => { window.__calls.push([String(k), JSON.stringify(o ?? null)]); return {}; }) });
      if (!pc) { window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] }; return; }
      const pcAll = all.map((x) => ({ ...x, dir: '/home/w/Downloads' }));
      const b = { platform: 'desktop', available: true, os: 'linux', list: async () => pcAll, defaultDir: async () => '/home/w/Downloads', freeSpace: async () => 5e11, onTasks: (cb) => { cb(pcAll); return () => {}; }, on: () => () => {} };
      window.kurokawaTools = new Proxy(b, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : async (o) => { window.__calls.push([String(k), JSON.stringify(o ?? null)]); return undefined; }) });
    }, { lang, tasks, pc, theme, mem: { [`${pc ? '/home/w/Downloads' : '/sdcard/Download'}/${SHOW}/${epName(1)}`]: { pos: 1400, duration: 1440, watched: true, at: 1 } } });
    const plays = async () => (await p.evaluate(() => window.__calls)).filter((c) => c[0] === 'localUrl' || (pc && c[0] !== 'setFiles' && /\.mkv/.test(c[1])));
    const reset = () => p.evaluate(() => { window.__calls.length = 0; });
    const waitPlay = async () => { for (let i = 0; i < 30; i++) { const c = await plays(); if (c.length) return c; await p.waitForTimeout(100); } return plays(); };
    const playedFile = (c) => c.map((x) => x[1]).join(' ');
    const open = async (id) => {
      if (!pc) { await p.evaluate((id) => { location.hash = `#/task/${id}?r=${Date.now()}`; }, id); await p.waitForTimeout(80); await p.evaluate((id) => { location.hash = `#/task/${id}`; }, id); }
      else { await p.evaluate(() => { location.hash = '#/downloads'; }); await p.waitForSelector(`.task-card[data-id="${id}"] .task-main`); await p.keyboard.press('Escape').catch(() => undefined); await p.waitForTimeout(150); await p.click(`.task-card[data-id="${id}"] .task-main`); }
      await p.waitForSelector('.task-detail .kt-hero'); await p.waitForTimeout(250);
    };
    const shot = async (name) => { if (shotDir) await p.screenshot({ path: path.join(shotDir, `DL1-${name}-${tag}-${lang}-${theme}.png`) }); };

    // The multi-episode torrent: 3 of 12 finished, Episode 1 watched.
    await p.goto(`http://127.0.0.1:${port}/${pc ? '#/downloads' : '#/task/m'}`); await open('m');
    const first = await p.evaluate(() => { const b = document.querySelector('.task-detail'); const c = [...b.children].find((e) => !e.hidden && e.getBoundingClientRect().height > 0); return c ? c.className : ''; });
    check(`[${tag}] the strip is the first thing on the page, above the torrent's details`, /dl-ready/.test(first), first);
    const label = await p.$eval('.dl-ready-main .dl-ready-label', (e) => e.textContent).catch(() => '');
    check(`[${tag}] it offers the next finished episode not watched (Episode 2)`, label === (lang === 'ar' ? 'الحلقة 2' : 'Episode 2'), label);
    check(`[${tag}] the raw file name small under it`, (await p.$eval('.dl-ready-main .dl-ready-raw', (e) => e.textContent).catch(() => '')) === epName(2));
    check(`[${tag}] a chevron after it`, (await p.$$('.dl-ready-main .dl-ready-go svg')).length === 1);
    const sum = await p.$eval('.dl-ready-more > summary', (e) => e.textContent.trim()).catch(() => '');
    check(`[${tag}] «3 episodes ready»`, /3/.test(sum), sum);
    const hero = await p.$eval('.kt-hero', (e) => e.getBoundingClientRect().top).catch(() => 0); const strip = await p.$eval('.dl-ready', (e) => e.getBoundingClientRect()).catch(() => null);
    check(`[${tag}] the torrent's card below the strip`, !!strip && strip.bottom <= hero + 1, { strip, hero });
    check(`[${tag}] the strip's rows are 48 px or taller${pc ? ' (40 on a computer)' : ''}`, (await p.$eval('.dl-ready-main', (e) => e.getBoundingClientRect().height).catch(() => 0)) >= (pc ? 40 : 48));
    check(`[${tag}] nothing wider than the screen`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await shot('strip-multi');
    await p.click('.dl-ready-more > summary', { timeout: 3000 }).catch(() => undefined); await p.waitForTimeout(150);
    const rows = await p.$$eval('.dl-ready-row .dl-ready-label', (e) => e.map((x) => x.textContent));
    check(`[${tag}] the list: the three finished, in order`, rows.length === 3 && /1/.test(rows[0]) && /3/.test(rows[2]), rows);
    check(`[${tag}] list rows 48 px or taller${pc ? ' (40 on a computer)' : ''}`, (await p.$$eval('.dl-ready-row', (e) => (e.length ? Math.min(...e.map((x) => x.getBoundingClientRect().height)) : 0))) >= (pc ? 40 : 48));
    check(`[${tag}] the list open: the list alone (the top row hidden), the one offered marked «Next»`, !(await p.isVisible('.dl-ready-main').catch(() => true)) && (await p.$$eval('.dl-ready-row.on .dl-ready-next', (e) => e.length).catch(() => 0)) === 1 && /2/.test(await p.$eval('.dl-ready-row.on .dl-ready-label', (e) => e.textContent).catch(() => '')));
    check(`[${tag}] «N episodes ready» is ${pc ? 40 : 48} px or taller, its chevron under the strip's`, (await p.$eval('.dl-ready-more > summary', (e) => e.getBoundingClientRect().height).catch(() => 0)) >= (pc ? 40 : 48));
    await shot('strip-multi-open');
    await p.click('.dl-ready-more > summary', { timeout: 3000 }).catch(() => undefined); await p.waitForTimeout(150);
    const al = await p.evaluate(() => { const a = document.querySelector('.dl-ready-main .dl-ready-go')?.getBoundingClientRect(); const b = document.querySelector('.dl-ready-more > summary .dl-ready-go')?.getBoundingClientRect(); return a && b ? Math.abs((a.left + a.right) / 2 - (b.left + b.right) / 2) : 99; });
    check(`[${tag}] the two chevrons in one column`, al <= 2, al);
    // The strip's tap: that file, once.
    await reset(); await p.dblclick('.dl-ready-main', { timeout: 3000 }).catch(() => undefined); const c1 = await waitPlay(); await p.waitForTimeout(400); const c1b = await plays();
    check(`[${tag}] a tap on the strip opens Episode 2 (once for a double-click)`, c1.length >= 1 && playedFile(c1).includes(epName(2)) && c1b.length === c1.length, c1b);
    // A finished row: the whole row plays; its box does not; an unfinished row does nothing.
    await open('m'); await p.waitForSelector('.kt-files .kt-file');
    const row3 = p.locator('.kt-files-list .kt-file', { hasText: epName(3) });
    await reset(); await row3.locator('.kt-file-name').click(); const c2 = await waitPlay();
    check(`[${tag}] a tap on a finished episode's row plays it`, playedFile(c2).includes(epName(3)), c2);
    await p.waitForTimeout(900); await reset(); await row3.locator('.kt-file-box').click(); await p.waitForTimeout(1000);
    check(`[${tag}] its box does not play it`, !(await plays()).length, await p.evaluate(() => window.__calls));
    await row3.locator('.kt-file-box').click(); await p.waitForTimeout(900);
    await reset(); await p.locator('.kt-files-list .kt-file', { hasText: epName(5) }).locator('.kt-file-name').click(); await p.waitForTimeout(800);
    check(`[${tag}] an unfinished row has no action`, !(await plays()).length && !(await p.locator('.kt-files-list .kt-file', { hasText: epName(5) }).getAttribute('role')), await plays());
    await reset(); await p.locator('.kt-files-list .kt-file', { hasText: epName(1) }).focus(); await p.keyboard.press('Enter'); const c3 = await waitPlay();
    check(`[${tag}] Enter on a focused finished row plays it`, playedFile(c3).includes(epName(1)), c3);
    // The header's ⋮: the download's menu.
    await open('m'); await p.waitForSelector('.task-view .topbar .task-more', { timeout: 3000 }).catch(() => undefined);
    const gap = await p.evaluate(() => { const m = document.querySelector('.task-view .topbar .task-more'); if (!m) return -1; const c = m.nextElementSibling; if (!c) return null; const a = m.getBoundingClientRect(), b = c.getBoundingClientRect(); return Math.max(b.left - a.right, a.left - b.right); });
    check(`[${tag}] the page's header has the download's ⋮`, gap !== -1);
    if (gap !== null && gap !== -1) check(`[${tag}] ⋮ beside Close, 8 px or more apart`, gap >= 8, gap);
    if (pc) check(`[${tag}] the computer's details pane has ⋮ and Close`, gap !== null && gap !== -1);
    await p.click('.task-view .topbar .task-more', { timeout: 3000 }).catch(() => undefined); await p.waitForSelector('.sheet .dest-row', { timeout: 3000 }).catch(() => undefined);
    const menu = await p.$$eval('.sheet .dest-row', (e) => e.map((x) => x.textContent.trim()));
    check(`[${tag}] the header's ⋮ opens the download's menu (no «Details» on its own page)`, menu.length > 0 && !menu.some((m) => /^(Details|التفاصيل)$/.test(m)), menu);
    await p.waitForTimeout(600); await shot('menu');
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    // A single video: its own name; nothing finished: no strip.
    await open('s');
    const sl = await p.$eval('.dl-ready-main .dl-ready-label', (e) => e.textContent).catch(() => '');
    check(`[${tag}] a single video: its title, the raw name under it, no list`, /Invented Film/.test(sl) && !(await p.$('.dl-ready-more')), sl);
    await shot('strip-single');
    await open('n');
    check(`[${tag}] nothing finished: no strip`, !(await p.$('.dl-ready:not([hidden])')));
    check(`[${tag}] no page errors`, !errors.length, errors);
    await p.close();
  }
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
