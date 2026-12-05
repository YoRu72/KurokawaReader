// node tests/subtracks.cjs [--shots <dir>] — PLY2 I: the Subtitles sheet mirrors the engine. On a stubbed phone with
// mpv: the engine says the Arabic track is on (sid) — the sheet ticks it (never a «No subtitles» row, in any
// language); each track row is a square check box (48 px row); a second track ticked goes to mpv's second slot
// (secondary-sid), the first untouched; unticking the first promotes the second; unticking the last turns them off and
// a plain line says «Subtitles are off»; with «Subtitles shown at once» = 1 another track replaces the first. Alone:
// the toggle rule.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const esb = require('esbuild');
const DIST = path.join(__dirname, '..', 'dist'); const SRC = path.join(__dirname, '..', 'src');
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })();
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };

(async () => {
  try {
    const S = await load('player/subSelect.ts'); const T = S.toggleSlots; const a = { k: 'mpv', id: 1 }, b = { k: 'mpv', id: 2 }, c = { k: 'page', id: 'x.srt' };
    const ids = (l) => l.map((x) => x.id).join(',');
    ok('alone: free → first slot', ids(T([], a, 2)) === '1');
    ok('alone: one on → second slot', ids(T([a], b, 2)) === '1,2');
    ok('alone: first unticked → second promoted', ids(T([a, b], a, 2)) === '2');
    ok('alone: second unticked', ids(T([a, b], b, 2)) === '1');
    ok('alone: full → the first replaced', ids(T([a, b], c, 2)) === 'x.srt,2');
    ok('alone: max 1 → replaced', ids(T([a], b, 1)) === '2');
    ok('alone: the last unticked → none', ids(T([a], a, 2)) === '');
  } catch (e) { ok('alone: module', false, String(e.message).slice(0, 200)); }
  for (const lang of ['en', 'ar', 'ja', 'ko', 'zh']) { const s = fs.readFileSync(path.join(SRC, 'i18n', `${lang}.ts`), 'utf8'); ok(`${lang}: no «No subtitles» string (subsOff) left`, !/\bsubsOff:/.test(s)); }
  ok('the code uses no subsOff', !/subsOff\b/.test(fs.readFileSync(path.join(SRC, 'player', 'subtitles.ts'), 'utf8')));

  const web = serve().listen(0); const port = web.address().port; const br = await chromium.launch();
  const ctx = await br.newContext({ viewport: { width: 412, height: 900 }, hasTouch: true, isMobile: true, colorScheme: 'dark' });
  await ctx.addInitScript(() => {
    const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d)); window.__calls = [];
    const task = { id: 't1', kind: 'http', name: 'Show 04.mkv', source: { url: 'https://x/f.mkv' }, dir: '/sdcard/Download', state: 'done', done: 100, total: 100, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Show 04.mkv', size: 100, done: 100, priority: 1 }], addedAt: Date.now(), engine: 'native' };
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: new Proxy({
      addListener: async (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => undefined }; },
      list: async () => ({ tasks: [task] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
      packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '1', size: 1 }, mpv: { version: 'm1', size: 1 }, abi: 'arm64-v8a' }),
      mpvAvailable: async () => ({ available: true }),
      mpvOpen: async (o) => { window.__calls.push(['open', o.url, o.options]); }, mpvSet: async (o) => { window.__calls.push(['set', o.name, o.value]); }, mpvCommand: async (o) => { window.__calls.push(['cmd', ...o.args]); }, mpvClose: async () => { window.__calls.push(['close']); },
      fontsPut: async (o) => ({ path: '/f/kt-' + o.name, dir: '/f' }), localUrl: async () => ({ url: 'http://127.0.0.1:9/file' }),
    }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) } };
    if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
    localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', subLangs: ['ar', 'en'], lang: 'en', uiMode: 'dark' })); localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now()));
  });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const calls = () => p.evaluate(() => window.__calls); const reset = () => p.evaluate(() => { window.__calls = []; });
  await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForSelector('.task-card', { timeout: 15000 });
  await p.click('.task-card button[aria-label="Play"]'); await p.waitForTimeout(300); if (await p.$('.get-card')) await p.click('.get-card .btn.primary');
  await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 }); await p.waitForTimeout(500);
  const tl = (sid, sec) => JSON.stringify([{ id: 1, type: 'video', selected: true }, { id: 1, type: 'audio', lang: 'jpn', selected: true }, { id: 1, type: 'sub', lang: 'ara', codec: 'ass', title: 'Arabic', selected: sid === 1 || sec === 1 }, { id: 2, type: 'sub', lang: 'eng', codec: 'subrip', title: 'English', selected: sid === 2 || sec === 2 }]);
  const engine = (sid, sec) => p.evaluate(([v, sid, sec]) => { const e = window.__emit; e('mpv', { prop: 'track-list', value: v }); e('mpv', { prop: 'sid', value: sid || false }); e('mpv', { prop: 'secondary-sid', value: sec || false }); }, [tl(sid, sec), sid, sec]);
  await p.evaluate(() => { const e = window.__emit; e('mpv', { prop: 'duration', value: 1400 }); e('mpv', { event: 'loaded' }); e('mpv', { prop: 'pause', value: false }); e('mpv', { prop: 'time-pos', value: 30 }); });
  await engine(1, 0);
  const sheet = async () => {
    await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => x.remove()));
    await p.evaluate(() => [...document.querySelectorAll('.kt-top button')].find((x) => /subtitle/i.test(x.getAttribute('aria-label') || ''))?.click());
    await p.waitForSelector('.sheet .dest-row', { timeout: 5000 }); await p.waitForTimeout(150);
    return p.evaluate(() => { const sh = document.querySelector('.sheet'); const rows = [...sh.querySelectorAll('.kt-subrow')]; return { text: sh.textContent, radios: sh.querySelectorAll('input[type="radio"][name="kt-sub"]').length, rows: rows.map((r) => ({ name: r.querySelector('.name')?.textContent, on: !!r.querySelector('input.kt-check')?.checked, h: Math.round(r.getBoundingClientRect().height), box: (() => { const i = r.querySelector('input.kt-check'); if (!i) return null; const b = i.getBoundingClientRect(); return Math.abs(b.width - b.height) < 1 ? 'square' : `${b.width}x${b.height}`; })() })), off: !!sh.querySelector('.kt-subs-off') }; });
  };
  const tap = async (name) => { await p.evaluate((n) => [...document.querySelectorAll('.sheet .kt-subrow')].find((r) => r.querySelector('.name')?.textContent === n)?.querySelector('input')?.click(), name); await p.waitForTimeout(200); };
  let s = await sheet(); console.log('rows:', JSON.stringify(s.rows));
  ok('engine sid=1 → the Arabic row ticked, the English not', s.rows.find((r) => r.name === 'Arabic')?.on === true && s.rows.find((r) => r.name === 'English')?.on === false, s.rows);
  ok('no «No subtitles» row, no radio list', !/No subtitles/.test(s.text) && s.radios === 0, s);
  ok('each track row a square check box, ≥ 48 px', s.rows.length >= 2 && s.rows.every((r) => r.box === 'square' && r.h >= 48), s.rows);
  ok('no «Subtitles are off» while one is on', !s.off);
  if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, 'subtracks-two.png') }); }
  await reset(); await tap('English'); let c = await calls();
  ok('English ticked → secondary-sid=2, sid untouched', c.some((x) => x[1] === 'secondary-sid' && x[2] === '2') && !c.some((x) => x[1] === 'sid'), c);
  await engine(1, 2); s = await sheet(); ok('engine says both → both ticked', s.rows.filter((r) => r.on).length === 2, s.rows);
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'subtracks-both.png') });
  await reset(); await tap('Arabic'); c = await calls();
  ok('the first unticked → the second promoted (sid=2, secondary-sid=no)', c.some((x) => x[1] === 'sid' && x[2] === '2') && c.some((x) => x[1] === 'secondary-sid' && x[2] === 'no'), c);
  await engine(2, 0); s = await sheet(); await reset(); await tap('English'); c = await calls();
  ok('the last unticked → sid=no', c.some((x) => x[1] === 'sid' && x[2] === 'no'), c);
  await engine(0, 0); s = await sheet();
  ok('none on → «Subtitles are off» as a plain line, nothing ticked, still no «No subtitles»', s.off && /Subtitles are off/.test(s.text) && !s.rows.some((r) => r.on) && !/No subtitles/.test(s.text), s);
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'subtracks-off.png') });
  await p.evaluate(() => { const k = JSON.parse(localStorage.getItem('kt.player') || '{}'); k.subsAtOnce = 1; localStorage.setItem('kt.player', JSON.stringify(k)); });
  await p.evaluate(() => { location.hash = '#/'; }); await p.reload(); await p.waitForSelector('.task-card', { timeout: 15000 }); await p.click('.task-card button[aria-label="Play"]'); await p.waitForTimeout(300); if (await p.$('.get-card')) await p.click('.get-card .btn.primary');
  await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 }); await p.waitForTimeout(500);
  await engine(1, 0); s = await sheet(); await reset(); await tap('English'); c = await calls();
  ok('«Subtitles shown at once» = 1 → the other replaces it (sid=2, no secondary)', c.some((x) => x[1] === 'sid' && x[2] === '2') && !c.some((x) => x[1] === 'secondary-sid' && x[2] === '2'), c);
  ok('no page errors', !errs.length, errs);
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
