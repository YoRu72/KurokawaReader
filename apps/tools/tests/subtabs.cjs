// node tests/subtabs.cjs: a phone's Subtitles menu as another player's tabs (subtitles.ts subsSheet) on a stubbed
// phone with mpv: it opens on Tracks; each tab shows its own rows (no track rows outside Tracks); a control changed in
// a tab reaches mpv at once (a swatch → sub-color, the R slider → sub-color, alignment → sub-align-x, line spacing →
// sub-spacing, a delay chip → sub-delay, a look → sub-scale); the arrow keys move between tabs (mirrored in Arabic);
// the tracks are switches (role="switch"), never check boxes; no yellow swatch.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); if (!c) fails++; };
(async () => {
  const web = serve().listen(0); const port = web.address().port; const br = await chromium.launch();
  for (const LANG of ['en', 'ar']) {
    const ctx = await br.newContext({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true, colorScheme: 'dark' });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    await ctx.addInitScript(([LANG]) => {
      const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d)); window.__calls = [];
      const task = { id: 't1', kind: 'http', name: 'Film.mkv', source: { url: 'https://x/f.mkv' }, dir: '/sdcard/Download', state: 'done', done: 100, total: 100, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Film.mkv', size: 100, done: 100, priority: 1 }], addedAt: Date.now(), engine: 'native' };
      const plugin = new Proxy({
        addListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => undefined }; },
        list: async () => ({ tasks: [task] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
        packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '1', size: 1 }, mpv: { version: 'm1', size: 1 }, abi: 'arm64-v8a' }),
        mpvAvailable: async () => ({ available: true }), mpvOpen: async (o) => { window.__calls.push(['open', o.url]); },
        mpvSet: async (o) => { window.__calls.push(['set', o.name, String(o.value)]); }, mpvCommand: async (o) => { window.__calls.push(['cmd', ...o.args]); }, mpvClose: async () => undefined,
        mpvGet: async () => ({ value: null }), fontsPut: async (o) => ({ path: '/f/kt-' + o.name, dir: '/f' }),
        localUrl: async (o) => ({ url: 'http://127.0.0.1:9/file?p=' + encodeURIComponent(o.path) }),
      }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
      if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
      localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', subLangs: ['en'], lang: LANG, uiMode: 'dark' })); localStorage.setItem('kr.lang', LANG); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player.hint', '1');
    }, [LANG]);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    const mark = () => p.evaluate(() => window.__calls.length); const setsSince = async (n) => (await p.evaluate(() => window.__calls)).slice(n).filter((x) => x[0] === 'set');
    await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForSelector('.task-card', { timeout: 15000 });
    await p.click('.task-card button.primary, .task-card button[aria-label="Play"], .task-card button[aria-label="تشغيل"]'); await p.waitForTimeout(300); if (await p.$('.get-card')) await p.click('.get-card .btn.primary');
    await p.waitForFunction(() => window.__calls.some((x) => x[0] === 'open'), null, { timeout: 15000 }).catch(() => undefined);
    await p.evaluate(() => { const e = window.__emit; e('mpv', { prop: 'duration', value: 90 }); e('mpv', { event: 'loaded' }); e('mpv', { prop: 'track-list', value: JSON.stringify([{ id: 1, type: 'video', selected: true }, { id: 1, type: 'audio', lang: 'jpn', selected: true }, { id: 1, type: 'sub', lang: 'eng', codec: 'subrip', title: 'English', selected: true }, { id: 2, type: 'sub', lang: 'ara', codec: 'ass', title: 'Arabic' }]) }); e('mpv', { prop: 'sid', value: 1 }); e('mpv', { prop: 'pause', value: true }); });
    await p.waitForTimeout(500);
    await p.evaluate(() => { document.querySelector('.kt-player')?.classList.remove('hide-ui'); document.querySelector('.kt-top [data-icon="subtitles"]')?.click(); }); await p.waitForSelector('.sheet .kt-subtabs', { timeout: 5000 }); await p.waitForSelector('.sheet .kt-subrow', { timeout: 5000 }).catch(() => undefined);
    const tabNow = () => p.evaluate(() => document.querySelector('.sheet .kt-subtab[aria-selected="true"]')?.dataset.tab);
    const tab = async (k) => { await p.evaluate((k) => document.querySelector(`.sheet .kt-subtab[data-tab="${k}"]`).click(), k); await p.waitForTimeout(350); };
    ok(`${LANG}: opens on Tracks; the tracks are switches, no check boxes`, (await tabNow()) === 'tracks' && (await p.evaluate(() => { const b = [...document.querySelectorAll('.sheet .kt-subrow input')]; return b.length >= 1 && b.every((x) => x.getAttribute('role') === 'switch'); })));
    const order = await p.evaluate(() => [...document.querySelectorAll('.sheet .kt-subtab')].map((b) => [b.dataset.tab, Math.round(b.getBoundingClientRect().left)]));
    ok(`${LANG}: the tabs in reading order (${LANG === 'ar' ? 'right to left' : 'left to right'})`, order.every((x, i) => !i || (LANG === 'ar' ? x[1] < order[i - 1][1] : x[1] > order[i - 1][1])), order);
    await p.focus('.sheet .kt-subtab[data-tab="tracks"]'); await p.keyboard.press(LANG === 'ar' ? 'ArrowLeft' : 'ArrowRight'); await p.waitForTimeout(350);
    ok(`${LANG}: the arrow key toward the reading end opens the next tab`, (await tabNow()) === 'type');
    ok(`${LANG}: Text has the font, the size and no track rows`, await p.evaluate(() => !!document.querySelector('.sheet [data-row="subfont"]') && !!document.querySelector('.sheet .kt-vs-subsize') && !document.querySelector('.sheet .kt-subrow')));
    let n = await mark(); await p.evaluate(() => [...document.querySelectorAll('.sheet .kt-align-chips .chip')][0].click()); await p.waitForTimeout(60);
    let s = await setsSince(n); ok(`${LANG}: alignment left → sub-align-x left at once`, s.some((x) => x[1] === 'sub-align-x' && x[2] === 'left'), s);
    n = await mark(); await p.evaluate(() => { const i = document.querySelector('.sheet .kt-vs-spacing input'); i.value = '3'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await p.waitForTimeout(60);
    s = await setsSince(n); ok(`${LANG}: line spacing 3 → sub-spacing 3`, s.some((x) => x[1] === 'sub-spacing' && Number(x[2]) === 3), s);
    await tab('colours');
    const sw = await p.evaluate(() => [...document.querySelectorAll('.sheet .kt-swatch')].map((b) => b.dataset.c));
    const yellowish = (hex) => { const n2 = parseInt(hex.slice(1), 16); const r = (n2 >> 16) & 255, g = (n2 >> 8) & 255, b = n2 & 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx - mn < 40) return false; let hue = mx === r ? ((g - b) / (mx - mn)) * 60 : mx === g ? (2 + (b - r) / (mx - mn)) * 60 : (4 + (r - g) / (mx - mn)) * 60; if (hue < 0) hue += 360; return hue >= 20 && hue <= 70; };
    ok(`${LANG}: swatches for the text and the outline, none yellow, amber or orange`, sw.length >= 10 && !sw.some(yellowish), sw);
    n = await mark(); await p.evaluate(() => document.querySelector('.sheet .kt-colr-subcolor .kt-swatch[data-c="#80deea"]').click()); await p.waitForTimeout(60);
    s = await setsSince(n); ok(`${LANG}: a swatch → sub-color at once (#AARRGGBB)`, s.some((x) => x[1] === 'sub-color' && /^#FF80DEEA$/i.test(x[2])), s);
    n = await mark(); await p.evaluate(() => { const i = document.querySelector('.sheet .kt-vs-subcolor-r input'); i.value = '0'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await p.waitForTimeout(60);
    s = await setsSince(n); ok(`${LANG}: red 0 → sub-color #FF00DEEA`, s.some((x) => x[1] === 'sub-color' && /^#FF00DEEA$/i.test(x[2])), s);
    // (S15, Harbor's: «Text opacity» — every colour's alpha — and the box's own colour card.)
    n = await mark(); await p.evaluate(() => { const i = document.querySelector('.sheet .kt-vs-subopacity input'); i.value = '50'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await p.waitForTimeout(60);
    s = await setsSince(n); ok(`${LANG}: text opacity 50 % → sub-color #8000DEEA and the outline at half`, s.some((x) => x[1] === 'sub-color' && /^#8000DEEA$/i.test(x[2])) && s.some((x) => x[1] === 'sub-border-color' && /^#80/.test(x[2])), s);
    ok(`${LANG}: a box colour card with its swatches`, await p.evaluate(() => document.querySelectorAll('.sheet .kt-colr-subboxcolor .kt-swatch').length >= 4));
    await tab('misc'); ok(`${LANG}: More has the place and «Dual subtitles» (S9)`, await p.evaluate(() => !!document.querySelector('.sheet .kt-vs-subpos') && !!document.querySelector('.sheet .kt-dual')));
    await tab('delay'); n = await mark(); await p.evaluate(() => [...document.querySelectorAll('.sheet .kt-delay-chips .chip')][3].click()); await p.waitForTimeout(100);
    s = await setsSince(n); ok(`${LANG}: the +0.1 s chip → sub-delay 0.1`, s.some((x) => x[1] === 'sub-delay' && Math.abs(Number(x[2]) - 0.1) < 1e-6), s);
    await tab('looks'); ok(`${LANG}: the last tab, picked, is whole inside the row (not cut at the edge)`, await p.evaluate(() => { const r = document.querySelector('.sheet .kt-subtabs').getBoundingClientRect(); const b = document.querySelector('.sheet .kt-subtab[aria-selected="true"]').getBoundingClientRect(); return b.left >= r.left + 6 && b.right <= r.right - 6; })); n = await mark(); await p.evaluate(() => [...document.querySelectorAll('.sheet .kt-look')][1].click()); await p.waitForTimeout(150);
    s = await setsSince(n); ok(`${LANG}: a look (Foreign, 125 %) → sub-scale 1.25`, s.some((x) => x[1] === 'sub-scale' && x[2] === '1.25'), s);
    ok(`${LANG}: no page errors`, !errs.length, errs);
    await ctx.close();
  }
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
