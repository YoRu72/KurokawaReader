// node tests/mpvsubfont.cjs — PLY2 E/H/I2: a font from the fonts folder takes effect on the phone's mpv. On a stubbed
// phone: the folder is chosen (one fixture font, family «Caladea»), the player opens on mpv. Asserted on the calls the
// page makes: the fonts folder (sub-fonts-dir) and the REAL family (sub-font, from the font's name table — never a
// display label) are in the options mpv gets BEFORE it loads the file, the app's own fonts put in that folder first;
// a font chosen while playing writes sub-font (no secondary-sub-font: mpv has none) and then rebuilds the renderer by writing the
// same folder spelled differently — and never touches the track (no sid=no, no sub-add); reopened, the chosen family
// goes in the open options. Alone (node): the Arabic placeholder is the first present family of the wanted list (a
// made-up stand-in here), else Uthman; the folder's other spelling.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const esb = require('esbuild');
const DIST = path.join(__dirname, '..', 'dist'); const FONT = path.join(__dirname, 'fixtures', 'Caladea-Bold.ttf'); const SRC = path.join(__dirname, '..', 'src');
const serve = () => http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  const f = p.startsWith('/font/') ? FONT : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  const ext = path.extname(f); res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }[ext] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();
const DIR = '/data/app/files/subfonts';
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };

(async () => {
  // ---- alone
  try {
    const R = await load('player/fontResolve.ts');
    ok('placeholder: the wanted family when present (any case)', R.placeholderFamily?.(['Caladea', 'stand in nassim'], ['Stand In Nassim']) === 'Stand In Nassim', R.placeholderFamily?.(['stand in nassim'], ['Stand In Nassim']));
    ok('placeholder: Uthman when absent', R.placeholderFamily?.(['Caladea'], ['Stand In Nassim']) === R.DEFAULT_SUB_FONT);
    ok('placeholder list names Bahij Nassim first', Array.isArray(R.PLACEHOLDER_AR) && R.PLACEHOLDER_AR[0] === 'Bahij Nassim', R.PLACEHOLDER_AR);
    const E = await load('player/subEngine.ts').catch(() => ({}));
    ok('the folder\'s other spelling (trailing slash toggled)', E.otherSpelling?.('/a/b') === '/a/b/' && E.otherSpelling?.('/a/b/') === '/a/b' && E.otherSpelling?.('') === null);
  } catch (e) { ok('alone: modules load', false, String(e.message)); }

  // ---- the phone
  const web = serve().listen(0); const port = web.address().port; const br = await chromium.launch();
  const ctx = await br.newContext({ viewport: { width: 412, height: 900 }, hasTouch: true, isMobile: true, colorScheme: 'dark' });
  await ctx.addInitScript(([port, DIR]) => {
    const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d)); window.__calls = JSON.parse(sessionStorage.getItem('calls') || '[]');
    const push = (x) => { window.__calls.push(x); sessionStorage.setItem('calls', JSON.stringify(window.__calls)); };
    const task = { id: 't1', kind: 'http', name: 'Show 04.mkv', source: { url: 'https://x/f.mkv' }, dir: '/sdcard/Download', state: 'done', done: 100, total: 100, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Show 04.mkv', size: 100, done: 100, priority: 1 }], addedAt: Date.now(), engine: 'native' };
    const file = { name: 'Caladea-Bold.ttf', path: `${DIR}/Caladea-Bold.ttf`, dir: false, size: 1000, mtime: 1 };
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: new Proxy({
      addListener: async (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => undefined }; },
      list: async () => ({ tasks: [task] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
      packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '1', size: 1 }, mpv: { version: 'm1', size: 1 }, abi: 'arm64-v8a' }),
      mpvAvailable: async () => ({ available: true }),
      mpvOpen: async (o) => push(['open', o.url, o.options]), mpvSet: async (o) => push(['set', o.name, o.value]), mpvCommand: async (o) => push(['cmd', ...o.args]), mpvClose: async () => push(['close']),
      fontsPut: async (o) => { push(['put', o.name]); return { path: `${DIR}/kt-${o.name}`, dir: DIR }; },
      pickDir: async () => ({ dir: 'content://p/tree/primary%3AFonts', uri: 'content://p/tree/primary%3AFonts', name: 'Fonts' }),
      fontsSync: async () => ({ dir: DIR, files: [{ path: file.path, size: 1000, mtime: 1 }], dropped: 0, droppedBytes: 0, archives: 0, name: 'Fonts', skipped: {}, seen: 1, authority: 'p', sdk: 34 }),
      listDir: async (o) => ({ entries: o.path === DIR ? [file] : [] }),
      localUrl: async (o) => ({ url: /\.ttf$/.test(o.path) ? `http://127.0.0.1:${port}/font/x.ttf` : 'http://127.0.0.1:9/file' }), streamUrl: async () => ({ url: 'http://127.0.0.1:9/t1/0' }),
    }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) } };
    if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
    localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', subLangs: ['ar', 'en'], lang: 'en', uiMode: 'dark' })); localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now()));
  }, [port, DIR]);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const calls = () => p.evaluate(() => window.__calls);
  await p.goto(`http://127.0.0.1:${port}/#/settings/player`); await p.waitForSelector('.kt-fontdir', { state: 'attached', timeout: 15000 }); await p.waitForTimeout(400);
  await p.waitForSelector('.kt-fontdir button', { state: 'attached', timeout: 10000 }); await p.evaluate(() => document.querySelector('.kt-fontdir button').click()); await p.waitForFunction(() => /Fonts found: 1/.test(document.querySelector('.kt-fontdir')?.textContent ?? ''), null, { timeout: 8000 }).catch(() => undefined);
  const play = async () => {
    await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForSelector('.task-card', { timeout: 15000 }); await p.evaluate(() => { window.__calls = []; sessionStorage.setItem('calls', '[]'); });
    await p.click('.task-card button[aria-label="Play"]'); await p.waitForTimeout(300); if (await p.$('.get-card')) await p.click('.get-card .btn.primary');
    await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 }); await p.waitForFunction(() => window.__calls.some((x) => x[0] === 'open'), null, { timeout: 8000 }).catch(() => undefined);
  };
  await play();
  let c = await calls(); const oi = c.findIndex((x) => x[0] === 'open'); const open = c[oi];
  ok('mpv told the fonts folder before loading (sub-fonts-dir in the open options)', open && open[2]['sub-fonts-dir'] === DIR, open && open[2]);
  ok('mpv told the real default family before loading (sub-font)', open && open[2]['sub-font'] === 'KFGQPC Uthman Taha Naskh', open && open[2]['sub-font']);
  ok('the app\'s fonts put in the folder before the open', c.findIndex((x) => x[0] === 'put') >= 0 && c.findIndex((x) => x[0] === 'put') < oi, c.map((x) => x[0]));
  await p.evaluate(() => { const e = window.__emit; e('mpv', { prop: 'duration', value: 1400 }); e('mpv', { event: 'loaded' });
    e('mpv', { prop: 'track-list', value: JSON.stringify([{ id: 1, type: 'video', codec: 'h264', selected: true }, { id: 1, type: 'audio', lang: 'jpn', selected: true }, { id: 1, type: 'sub', lang: 'ara', codec: 'ass', title: 'Arabic', selected: true }, { id: 2, type: 'sub', lang: 'eng', codec: 'subrip', title: 'English' }]) });
    e('mpv', { prop: 'sid', value: 1 }); e('mpv', { prop: 'pause', value: false }); e('mpv', { prop: 'time-pos', value: 30 }); });
  await p.waitForTimeout(300); await p.evaluate(() => { window.__calls = []; });
  await p.evaluate(() => [...document.querySelectorAll('.kt-top button')].find((x) => /subtitle/i.test(x.getAttribute('aria-label') || ''))?.click());
  await p.waitForSelector('.sheet .kt-subtab[data-tab="type"]', { timeout: 5000 }); await p.evaluate(() => document.querySelector('.sheet .kt-subtab[data-tab="type"]').click());   /* (PLY2b: the font is in the subtitle SETTINGS, behind the gear) */
    await p.waitForSelector('.sheet [data-row="subfont"]', { timeout: 5000 }); await p.evaluate(() => document.querySelector('.sheet [data-row="subfont"]').click());
  await p.waitForFunction(() => [...document.querySelectorAll('.sub-font-row')].some((x) => /Caladea/.test(x.textContent)), null, { timeout: 5000 }).catch(() => undefined);
  await p.evaluate(() => [...document.querySelectorAll('.sub-font-row')].find((x) => /Caladea/.test(x.textContent))?.click()); await p.waitForTimeout(600);
  c = await calls(); const sets = c.filter((x) => x[0] === 'set' || x[0] === 'cmd');
  const iFont = sets.findIndex((x) => x[1] === 'sub-font' && x[2] === 'Caladea'); const iDir = sets.findIndex((x, i) => i > iFont && x[1] === 'sub-fonts-dir' && (x[2] === `${DIR}/` || x[2] === DIR));
  ok('a folder font chosen: sub-font = its real family', iFont >= 0, sets);
  ok('then the renderer rebuilt (the folder written in its other spelling)', iDir > iFont && sets[iDir][2] === `${DIR}/`, sets);
  ok('no secondary-sub-font written (mpv has no such option; the second subtitle uses sub-font)', !sets.some((x) => x[1] === 'secondary-sub-font'), sets);
  ok('the track untouched: no sid=no, no sub-add, no sid change', !sets.some((x) => (x[1] === 'sid') || (x[0] === 'cmd' && x[1] === 'sub-add')), sets);
  await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => x.remove()));
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  await play(); c = await calls(); const open2 = c.find((x) => x[0] === 'open');
  ok('reopened: the chosen family in the open options', open2 && open2[2]['sub-font'] === 'Caladea', open2 && open2[2]);
  ok('no page errors', !errs.length, errs);
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
