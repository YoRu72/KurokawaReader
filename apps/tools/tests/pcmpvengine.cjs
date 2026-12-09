// node tests/pcmpvengine.cjs [--shots <dir>] — a computer's playback engine (M4), with fakes only (the desktop bridge a
// stand-in whose mpv is there or not, and whose mpv can fail):
//   · Settings → Player → Video & decoder (en, ar): «Playback engine» first — In-app (HTML5) by default, mpv chosen
//     from its sheet and kept (settings.pcEngine); every on/off a switch; nothing yellow, amber or orange; Arabic right
//     to left; mpv chosen where libmpv-2.dll did not load: the message, with the shell's reason;
//   · playing with mpv chosen but not there: a toast says so and the web view's own player plays it;
//   · playing with mpv there: the source's headers reach the shell as they are (not as an mpv option) with the reader's
//     mpv.conf lines (`extra`); mpv stopping («persistent-event-errors») is recovery's — a retry in software, then the
//     web view's own player.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist'); const CLIP = path.join(__dirname, 'fixtures', 'clip-320x180.webm');
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })();
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 240000).unref();
const shot = async (p, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await p.waitForTimeout(400); await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };
/** A colour in the yellow-to-orange band (hue 20–65°, saturated enough to read as such). */
const warm = (c) => { const m = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/.exec(c); if (!m || m[4] === '0') return false; const [r, g, b] = [m[1], m[2], m[3]].map(Number); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx - mn < 60) return false;
  const hh = mx === r ? ((g - b) / (mx - mn)) * 60 : mx === g ? (2 + (b - r) / (mx - mn)) * 60 : (4 + (r - g) / (mx - mn)) * 60; const hue = (hh + 360) % 360; return hue >= 20 && hue <= 65; };

(async () => {
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    const f = p === '/clip' ? CLIP : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webm': 'video/webm', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream';
    const size = fs.statSync(f).size; const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    if (m && /^video/.test(type)) { const a = Number(m[1]); const b = m[2] ? Number(m[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
    res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
  }).listen(0); const base = `http://127.0.0.1:${web.address().port}`;
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  /** `mpv`: 'missing' (libmpv-2.dll not found) or 'fails' (opens, then stops answering). */
  const ctxOf = async (lang, mpv, settings = {}, prefs = {}) => {
    const ctx = await br.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2, colorScheme: 'dark' });
    await ctx.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.fulfill({ status: 404, body: '' })));
    await ctx.addInitScript(([lang, mpv, settings, prefs]) => {
      if (!localStorage.getItem('seeded')) { localStorage.setItem('seeded', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang, uiMode: 'dark', playerPauseOverlay: false, ...settings })); localStorage.setItem('kt.player', JSON.stringify(prefs)); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); }
      const any = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : async () => undefined) });
      window.__opens = []; let cb = null;
      window.kurokawaTools = any({ platform: 'desktop', available: true, os: 'windows', list: async () => [], onTasks: (c) => { c([]); return () => {}; }, on: () => () => {}, defaultDir: async () => '/d',
        mpvAvailable: async () => (mpv === 'missing' ? { available: false, reason: 'libmpv-2.dll not found' } : { available: true, path: 'C:/kt/libmpv-2.dll' }),
        onMpv: (c) => { cb = c; return () => { cb = null; }; },
        mpvOpen: async (o) => { window.__opens.push(o); setTimeout(() => cb && cb({ error: 'persistent-event-errors' }), 300); },
        mpvGet: async () => ({ value: null }), writeTempBytes: async (o) => `/tmp/kurokawa-clip/${o.sub}/${o.name}` });
    }, [lang, mpv, settings, prefs]);
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
    await p.goto(`${base}/#/`); await p.waitForTimeout(800);
    return { ctx, p };
  };
  const toasts = (p) => p.evaluate(() => [...document.querySelectorAll('.toast, [role="status"]')].map((e) => e.textContent).join(' | '));

  // ---- Settings → Player → Video & decoder
  for (const lang of ['en', 'ar']) {
    const { ctx, p } = await ctxOf(lang, 'missing');
    await p.goto(`${base}/#/settings/player/decoding`); await p.waitForSelector('#player .set-sub[data-sub="decoding"] .kt-pc-engine', { timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(500);
    const r = await p.evaluate(() => { const sec = document.querySelector('#player .set-sub[data-sub="decoding"]'); const row = sec?.querySelector('.kt-pc-engine'); const rows = [...sec.querySelectorAll('.row')];
      const boxes = [...sec.querySelectorAll('input[type=checkbox]')]; const cols = [...sec.querySelectorAll('*')].flatMap((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor]);
      return { shown: !!row && !sec.hidden, first: rows[0] === row, label: row?.textContent, notSwitch: boxes.filter((i) => i.getAttribute('role') !== 'switch').length, cols, rtl: getComputedStyle(sec).direction === 'rtl', warn: !sec.querySelector('.kt-pc-engine-missing')?.hidden }; });
    ok(`settings ${lang}: «Playback engine» first in Video & decoder, In-app (HTML5) by default, no message while it is chosen`, r.shown && r.first && /HTML5/.test(r.label) && !r.warn, r);
    ok(`settings ${lang}: every on/off a switch; nothing yellow, amber or orange; ${lang === 'ar' ? 'right to left' : 'left to right'}`, !r.notSwitch && !r.cols.filter(warm).length && r.rtl === (lang === 'ar'), { ...r, cols: r.cols.filter(warm) });
    await shot(p, `settings-engine-${lang}`);
    await p.click('#player .kt-pc-engine .pick-btn'); await p.waitForTimeout(300);
    await p.locator('.sheet .dest-row, .sheet [role="option"], .sheet button', { hasText: /^mpv$/ }).first().click(); await p.waitForTimeout(800);
    const after = await p.evaluate(() => { const w = document.querySelector('#player .kt-pc-engine-missing'); return { kept: JSON.parse(localStorage.getItem('kt.settings')).pcEngine, label: document.querySelector('#player .kt-pc-engine')?.textContent, warn: w && !w.hidden ? w.textContent : null }; });
    ok(`settings ${lang}: mpv chosen and kept; libmpv-2.dll missing: the message with the shell's reason`, after.kept === 'mpv' && /mpv/.test(after.label) && !!after.warn && /libmpv-2\.dll not found/.test(after.warn), after);
    await shot(p, `settings-engine-missing-${lang}`);
    ok(`settings ${lang}: no page errors`, !p.errs.length, p.errs); await ctx.close();
  }

  // ---- mpv chosen, not there: the web view's own player, said once
  { const { ctx, p } = await ctxOf('en', 'missing', { pcEngine: 'mpv' });
    await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Harbour Lights S01E01' } })), `${base}/clip`);
    await p.waitForSelector('.kt-player video', { timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(600);
    const r = await p.evaluate(() => ({ video: !!document.querySelector('.kt-player video'), mpv: !!document.querySelector('.kt-mpv-video'), opens: window.__opens.length }));
    const ts = await toasts(p);
    ok('mpv missing: the web view\'s own player plays it, mpv never asked to open; a toast says so', r.video && !r.mpv && !r.opens && /mpv isn't available/.test(ts), { r, ts });
    await shot(p, 'play-mpv-missing');
    ok('mpv missing: no page errors', !p.errs.length, p.errs); await ctx.close(); }

  // ---- mpv there: headers and mpv.conf to the shell; mpv stops answering → software, then the web view
  { const { ctx, p } = await ctxOf('en', 'fails', { pcEngine: 'mpv' }, { mpvConf: 'deband=yes\nscripts=' });
    await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Harbour Lights S01E01', headers: { Referer: 'https://site.test/a,b', 'User-Agent': 'KT-Test' } } })), `${base}/clip`);
    await p.waitForFunction(() => window.__opens.length >= 1, null, { timeout: 15000 }).catch(() => undefined);
    const o1 = await p.evaluate(() => window.__opens[0]);
    ok('open: the headers as they are, not as an mpv option; the reader\'s mpv.conf lines as `extra`', !!o1 && o1.headers?.Referer === 'https://site.test/a,b' && o1.headers['User-Agent'] === 'KT-Test' && !('http-header-fields' in o1.options) && o1.extra === 'deband=yes\nscripts=', o1);
    await p.waitForFunction(() => !!document.querySelector('.kt-player video'), null, { timeout: 20000 }).catch(() => undefined); await p.waitForTimeout(500);
    const r = await p.evaluate(() => ({ video: !!document.querySelector('.kt-player video'), mpv: !!document.querySelector('.kt-mpv-video'), opens: window.__opens.map((o) => o.options.hwdec) }));
    ok('mpv stops answering: tried again in software (hwdec=no), then the web view\'s own player', r.video && !r.mpv && r.opens.length === 2 && r.opens[1] === 'no', r);
    ok('mpv fails: no page errors', !p.errs.length, p.errs); await ctx.close(); }

  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
