// node tests/netcheck.cjs [en|ar] [--shots <dir>]: Settings → Connection → «Check the network» (src/views/netCheck.ts).
// The page's rules without a browser: HTTPS trackers reached (any answer), none but the web answering (a warning),
// nothing (a failure); the shell's UDP and DHT answers as rows, a phone's «not checked». The shell's UDP half
// (desktop-tauri/src-tauri/src/netcheck.rs, std only) by `rustc --test` when rustc is here: BEP 15 connect, BEP 5
// find_node, a loopback tracker and router. Then the app (built dist/, a stand-in computer shell and a stand-in
// phone, made-up answers, no real site): the button, the sheet's three rows filled, «Check again»; 48 px targets on a
// phone; mirrored in Arabic.
const esbuild = require('esbuild'); const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { execFileSync } = require('node:child_process');
const args = process.argv.slice(2); const LANGS = args.includes('ar') ? ['ar'] : args.includes('en') ? ['en'] : ['en', 'ar'];
const shotDir = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null; if (shotDir) fs.mkdirSync(shotDir, { recursive: true });
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) { passes++; console.log('ok  ', n); } else { fails++; console.log('FAIL', n, x === undefined ? '' : JSON.stringify(x).slice(0, 400)); } };
const ROOT = path.join(__dirname, '..'); const DIST = path.join(ROOT, 'dist');
(async () => {
  /* ---------- the page's rules ---------- */
  const out = esbuild.buildSync({ stdin: { contents: "export * from './src/views/netCheck';", resolveDir: ROOT, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.woff2': 'empty', '.woff': 'empty', '.ttf': 'empty', '.otf': 'empty', '.css': 'empty', '.png': 'empty', '.wasm': 'empty', '.svg': 'text' } });
  const store = new Map(); globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  globalThis.window = globalThis; globalThis.document = { documentElement: { classList: { contains: () => false }, lang: 'en', dir: 'ltr' }, addEventListener() {}, createElementNS() { return {}; } }; globalThis.navigator ??= {};
  const m = {}; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports = {}, require); const N = m.exports;
  const asked = []; const answer = (map) => async (u) => { asked.push(u); const s = map(u); if (s === 'throw') throw new Error('refused'); return { status: s, url: u, headers: {}, body: '' }; };
  let s = await N.httpsStep(answer((u) => (u.includes('two') ? 400 : 'throw')), ['https://one.example/announce', 'https://two.example/announce']);
  ok('HTTPS: the first tracker that answers at all (a 400 too)', s.mark === 'ok' && s.detail.includes('two.example'), s);
  s = await N.httpsStep(answer((u) => (u === N.WEB_PROBE ? 200 : 'throw')), ['https://one.example/announce']);
  ok('HTTPS: no tracker, but the web works — a warning', s.mark === 'warn', s);
  s = await N.httpsStep(answer(() => 'throw'), ['https://one.example/announce']);
  ok('HTTPS: nothing — a failure', s.mark === 'fail', s);
  const u = N.udpSteps({ udp: { ok: true, host: 'tracker.example.org:1337' }, dht: { ok: true, nodes: 8 } });
  ok('the shell\'s answers: UDP reached (its host, no port), DHT with its nodes', u[0].mark === 'ok' && u[0].detail.includes('tracker.example.org') && !u[0].detail.includes('1337') && u[1].mark === 'ok' && u[1].detail.includes('8'), u);
  const w = N.udpSteps({ udp: { ok: false }, dht: { ok: false } });
  ok('UDP and DHT silent: warnings (HTTPS trackers can still find peers)', w.every((x) => x.mark === 'warn'));
  ok('no shell (a phone): «not checked on this device»', N.udpSteps(null).every((x) => x.mark === 'none'));

  /* ---------- the shell's UDP half ---------- */
  let rustc = ''; try { rustc = execFileSync('rustc', ['--version'], { encoding: 'utf8' }); } catch { /* none */ }
  if (rustc) {
    const bin = path.join(os.tmpdir(), `netcheck-${process.pid}`);
    try { execFileSync('rustc', ['--edition', '2021', '--test', path.join(ROOT, 'desktop-tauri/src-tauri/src/netcheck.rs'), '-o', bin], { stdio: 'pipe' }); const r = execFileSync(bin, [], { encoding: 'utf8' }); ok('netcheck.rs: its tests pass (rustc --test)', /test result: ok/.test(r), r.slice(-300)); }
    catch (e) { ok('netcheck.rs builds and its tests pass', false, String(e.stdout || e.stderr || e.message).slice(-600)); }
    fs.rmSync(bin, { force: true });
  } else console.log('skip netcheck.rs: no rustc here');

  /* ---------- the app ---------- */
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.log('FAIL dist/ not built (npm run build)'); process.exit(1); }
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ogg': 'audio/ogg' };
  const web = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); }).listen(0);
  const port = web.address().port; const br = await chromium.launch();
  for (const lang of LANGS) for (const phone of [false, true]) {
    const L = (x) => `[${lang} ${phone ? 'phone' : 'pc'}] ${x}`;
    const ctx = await br.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1258, height: 820 }, deviceScaleFactor: 2, colorScheme: 'dark', ...(phone ? { isMobile: true, hasTouch: true } : {}) });
    const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort('connectionrefused'));
    await p.addInitScript(({ phone, lang }) => {
      localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now()));
      localStorage.setItem('kt.settings', JSON.stringify({ uiMode: 'dark' }));
      window.__asked = 0; window.__checks = 0;
      // (Made-up answers: the first HTTPS tracker answers 400 — reached —; the shell's UDP tracker reached, the DHT silent.)
      const httpRequest = async (o) => { window.__asked++; await new Promise((r) => setTimeout(r, 300)); return { status: 400, url: o.url, headers: {}, body: '' }; };
      if (phone) {
        const api = { addListener: () => Promise.resolve({ remove() {} }), list: async () => ({ tasks: [] }), httpRequest };
        window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) }, PluginHeaders: [] };
        return;
      }
      const b = { platform: 'desktop', available: true, os: 'windows', list: async () => [], defaultDir: async () => 'C:\\Downloads', freeSpace: async () => 5e11, onTasks: (cb) => { cb([]); return () => {}; }, on: () => () => {}, onShell: () => () => {},
        http: httpRequest, netCheck: async () => { window.__checks++; await new Promise((r) => setTimeout(r, 500)); return { udp: { ok: true, host: 'tracker.opentrackr.org:1337' }, dht: { ok: false, host: '', nodes: 0 } }; } };
      window.kurokawaTools = new Proxy(b, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => undefined) });
    }, { phone, lang });
    await p.goto(`http://127.0.0.1:${port}/#/settings/connection`); await p.waitForTimeout(1500);
    const btn = p.locator('button.kt-netcheck');
    ok(L('Settings → Connection: the «Check» button'), (await btn.count()) === 1, await btn.count());
    if (!(await btn.count())) { await ctx.close(); continue; }
    if (phone) { const bx = await btn.boundingBox(); ok(L('the button is a 48 px target on a phone'), bx && bx.height >= 47.5, bx); }
    await btn.scrollIntoViewIfNeeded(); if (shotDir) await p.screenshot({ path: path.join(shotDir, `netcheck-row-${phone ? 'phone' : 'pc'}-${lang}-dark.png`) });
    await btn.click(); await p.waitForTimeout(150);
    ok(L('the sheet opens with three rows, checking'), (await p.locator('.nc-row.k-busy').count()) === 3);
    await p.waitForFunction(() => document.querySelectorAll('.nc-row:not(.k-busy)').length === 3, null, { timeout: 8000 }).catch(() => undefined);
    const rows = await p.$$eval('.nc-row', (es) => es.map((e) => ({ id: e.dataset.step, cls: e.className, text: e.textContent })));
    ok(L('HTTPS trackers: reached'), rows[0]?.id === 'https' && /k-ok/.test(rows[0].cls), rows[0]);
    if (phone) ok(L('a phone: UDP and DHT «not checked here»'), /k-none/.test(rows[1]?.cls) && /k-none/.test(rows[2]?.cls), rows);
    else ok(L('a computer: UDP reached through the shell, the DHT silent — a warning'), /k-ok/.test(rows[1]?.cls) && /opentrackr/.test(rows[1].text) && /k-warn/.test(rows[2]?.cls) && (await p.evaluate(() => window.__checks)) === 1, rows);
    ok(L('no yellow, amber or orange in the marks'), await p.$$eval('.nc-mark', (es) => es.every((e) => { const c = getComputedStyle(e); return [c.backgroundColor, c.color].every((v) => { const m = /rgba?\((\d+), (\d+), (\d+)/.exec(v); if (!m) return true; const [r, g, b] = m.slice(1).map(Number); return !(r > 150 && g > 90 && b < 0.6 * g && r > b + 80); }); })));
    if (lang === 'ar') ok(L('mirrored: the mark on the right'), await p.$eval('.nc-row', (e) => { const a = e.querySelector('.nc-mark').getBoundingClientRect(); const t = e.querySelector('.grow').getBoundingClientRect(); return a.left > t.left; }));
    if (shotDir) await p.screenshot({ path: path.join(shotDir, `netcheck-sheet-${phone ? 'phone' : 'pc'}-${lang}-dark.png`) });
    const again = p.locator('.sheet-actions button', { hasText: lang === 'ar' ? 'افحص مجددًا' : 'Check again' });
    if (phone) { const bx = await again.boundingBox(); ok(L('«Check again» is a 48 px target'), bx && bx.height >= 47.5, bx); }
    const before = await p.evaluate(() => window.__asked); await again.click(); await p.waitForTimeout(1200);
    ok(L('«Check again» asks again'), (await p.evaluate(() => window.__asked)) > before);
    ok(L('no page errors'), errors.length === 0, errors);
    await ctx.close();
  }
  await br.close(); web.close();
  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
