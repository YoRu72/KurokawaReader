// DL1-C: a computer keeps running in the background so downloads go on (fake desktop bridge, made-up data, nothing real
// reached). Checked: at start the shell is told keepRunning — on for Windows by default, off for Linux, on for an
// older install whose downloads' tray icon was on (one setting instead of two); Settings → Downloads has «Keep running
// in the background» on a computer and not on a phone, and flipping it tells the shell; the shell's words reach the
// page: the tray's Pause all / Resume all act on the downloads, the one-time note is remembered, the question asked when
// closing with downloads under way quits only on «Quit». The shell's own decision (hide / quit / ask) is desklogic.rs's
// #[test] dl1_close_to_tray; the tray itself is not verified here.
// node tests/dl1background.cjs [en|ar] [--shots <dir>]
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ogg': 'audio/ogg' };
const web = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const args = process.argv.slice(2); const lang = args.find((a) => a === 'en' || a === 'ar') || 'en';
const shotDir = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null; if (shotDir) fs.mkdirSync(shotDir, { recursive: true });
let fails = 0; const check = (what, ok, x) => { console.log(ok ? 'ok  ' : 'FAIL', what, ok ? '' : JSON.stringify(x ?? '').slice(0, 300)); if (!ok) fails++; };
const LABEL = { en: 'Keep running in the background', ar: 'العمل في الخلفية' }[lang];
(async () => {
  web.listen(0); const port = web.address().port; const br = await chromium.launch();
  const open = async (o) => {
    const p = await br.newPage({ viewport: o.phone ? { width: 412, height: 900 } : { width: 1280, height: 800 }, colorScheme: 'dark' }); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript(({ o, lang }) => {
      localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.settings', JSON.stringify({ uiMode: 'dark', ...(o.settings ?? {}) }));
      window.__prefs = []; window.__eng = [];
      const tasks = [{ id: 'a', kind: 'torrent', name: 'Made Up Pack', state: 'downloading', done: 5, total: 10, downSpeed: 1, upSpeed: 0, files: [], source: {}, dir: '/d', addedAt: 1 }, { id: 'b', kind: 'http', name: 'invented.bin', state: 'paused', done: 1, total: 10, downSpeed: 0, upSpeed: 0, files: [], source: {}, dir: '/d', addedAt: 2 }, { id: 'c', kind: 'torrent', name: 'Finished Thing', state: 'done', done: 10, total: 10, downSpeed: 0, upSpeed: 0, files: [], source: {}, dir: '/d', addedAt: 3 }];
      if (o.phone) {
        const api = { addListener: () => Promise.resolve({ remove() {} }), list: async () => ({ tasks: [] }) };
        window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) }, PluginHeaders: [] };
        return;
      }
      const shell = []; const b = { platform: 'desktop', available: true, os: o.os, list: async () => tasks, defaultDir: async () => '/home/w/Downloads', freeSpace: async () => 5e11, onTasks: (cb) => { cb(tasks); return () => {}; }, on: () => () => {},
        desktopPrefs: async (x) => { window.__prefs.push(x); return {}; }, onShell: (cb) => { shell.push(cb); window.__shell = (m) => shell.forEach((f) => f(m)); return () => {}; }, // (as bridge.js: every listener hears — src/check/all.ts listens too)
        pause: async (id) => { window.__eng.push(['pause', id]); }, resume: async (id) => { window.__eng.push(['resume', id]); } };
      window.kurokawaTools = new Proxy(b, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : async () => undefined) });
    }, { o, lang });
    await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForTimeout(1500);
    return { p, errors };
  };
  const keepSent = async (p) => (await p.evaluate(() => window.__prefs)).filter((x) => x && 'keepRunning' in x).map((x) => x.keepRunning);
  { const { p, errors } = await open({ os: 'windows' }); const k = await keepSent(p);
    check('Windows, nothing chosen: the shell told keepRunning: true at start', k.length >= 1 && k.every((v) => v === true), k);
    check('the tray icon follows the one setting (tray sent the same as keepRunning)', (await p.evaluate(() => window.__prefs.filter((x) => x && 'keepRunning' in x).every((x) => x.tray === x.keepRunning))));
    check('no separate «tray icon» switch any more', (await p.evaluate(() => { location.hash = '#/settings/downloads'; return new Promise((r) => setTimeout(() => r(document.body.textContent.includes('Icon in the tray with the speed')), 900)); })) === false);
    // Settings → Downloads: the row, on.
    await p.evaluate(() => { location.hash = '#/settings/downloads'; }); await p.waitForTimeout(900);
    const row = p.locator('label.switch-row', { hasText: LABEL });
    check('Settings → Downloads: «Keep running in the background» on a computer, on', (await row.count()) === 1 && (await row.locator('input').isChecked()), await row.count());
    if (shotDir && (await row.count())) { await row.scrollIntoViewIfNeeded(); await p.waitForTimeout(200); await p.screenshot({ path: path.join(shotDir, `DL1-settings-background-pc-${lang}-dark.png`) }); }
    await p.evaluate(() => { window.__prefs.length = 0; }); await row.locator('input').click({ timeout: 3000 }).catch(() => undefined); await p.waitForTimeout(500);
    const k2 = await keepSent(p); check('turned off: the shell told keepRunning: false', k2.length >= 1 && k2[k2.length - 1] === false, k2);
    // The shell's words.
    const hasShell = await p.evaluate(() => typeof window.__shell === 'function'); check('the page listens to the shell (onShell)', hasShell);
    if (hasShell) {
      await p.evaluate(() => window.__shell({ what: 'pauseAll' })); await p.waitForTimeout(500);
      const e1 = await p.evaluate(() => window.__eng.splice(0)); check('tray «Pause all»: the active download paused, the finished one left', JSON.stringify(e1) === '[["pause","a"]]', e1);
      await p.evaluate(() => window.__shell({ what: 'resumeAll' })); await p.waitForTimeout(500);
      const e2 = await p.evaluate(() => window.__eng.splice(0)); check('tray «Resume all»: the paused download resumed', JSON.stringify(e2) === '[["resume","b"]]', e2);
      await p.evaluate(() => window.__shell({ what: 'closeNoted' })); await p.waitForTimeout(200);
      check('the one-time note remembered', await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).power?.closeNoted === true));
      await p.evaluate(() => { window.__prefs.length = 0; window.__shell({ what: 'closeAsk' }); }); await p.waitForSelector('.sheet [data-act="quit-now"]', { timeout: 3000 }).catch(() => undefined); await p.waitForTimeout(400);
      if (shotDir) await p.screenshot({ path: path.join(shotDir, `DL1-close-ask-pc-${lang}-dark.png`) });
      const cancel = p.locator('.sheet .btn.tonal').first(); await cancel.click({ timeout: 3000 }).catch(() => undefined); await p.waitForTimeout(400);
      check('the question: Cancel does not quit', !(await p.evaluate(() => window.__prefs.some((x) => x.quitNow))));
      await p.evaluate(() => window.__shell({ what: 'closeAsk' })); await p.click('.sheet [data-act="quit-now"]', { timeout: 3000 }).catch(() => undefined); await p.waitForTimeout(300);
      check('the question: «Quit» quits (quitNow told to the shell)', await p.evaluate(() => window.__prefs.some((x) => x.quitNow === true)));
    }
    check('no page errors (Windows)', !errors.length, errors); await p.close(); }
  { const { p } = await open({ os: 'linux' }); const k = await keepSent(p); check('Linux, nothing chosen: keepRunning: false', k.length >= 1 && k.every((v) => v === false), k); await p.close(); }
  { const { p } = await open({ os: 'linux', settings: { power: { tray: true } } }); const k = await keepSent(p); check('an older install with the tray icon on: keepRunning: true (one setting now)', k.length >= 1 && k.every((v) => v === true), k); await p.close(); }
  { const { p } = await open({ os: 'windows', settings: { power: { keepRunning: false } } }); const k = await keepSent(p); check('chosen off on Windows: stays off', k.length >= 1 && k.every((v) => v === false), k); await p.close(); }
  { const { p } = await open({ phone: true }); await p.evaluate(() => { location.hash = '#/settings/downloads'; }); await p.waitForTimeout(900);
    check('a phone: no «Keep running in the background» row', (await p.locator('label.switch-row', { hasText: LABEL }).count()) === 0); await p.close(); }
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
