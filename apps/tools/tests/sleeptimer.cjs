// node tests/sleeptimer.cjs: the phone's sleep timer of any length (src/player/sleepRules.ts, menu/sleep.ts). The rules: the
// chips, a press of − or +, what is kept. Then the sheet in a browser on a phone's screen (dist/, a clip ffmpeg makes): 25
// minutes typed and started, a running timer changed by the slider, by + and by typing, cancelled, opened again, the
// app started again, the end of the episode, the timer's end. SHOTS=<folder> also keeps pictures, English and Arabic.
const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const http = require('node:http'); const { execFileSync } = require('node:child_process'); const esb = require('esbuild');
const ROOT = path.join(__dirname, '..'); const DIST = path.join(ROOT, 'dist'); const SHOTS = process.env.SHOTS; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 700)); if (!c) fails++; }; const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function rules() {
  const out = esb.buildSync({ entryPoints: [path.join(ROOT, 'src/player/sleepRules.ts')], bundle: true, format: 'cjs', write: false }); const m = { exports: {} }; new Function('module', 'exports', out.outputFiles[0].text)(m, m.exports); const R = m.exports;
  const ready = [15, 30, 45, 60, 90, 120];
  ok('rules: + and − go to the next full five', same([25, 27, 3, 180, 598, 600].map((v) => R.sleepStep(v, 1)), [30, 30, 5, 185, 600, 600]) && same([25, 27, 5, 3, 185].map((v) => R.sleepStep(v, -1)), [20, 25, 5, 3, 180]));
  ok('rules: a length is whole and within 1–600; none is half an hour', same([25.4, 0, -3, 900, undefined, NaN, '40'].map(R.sleepLength), [25, 1, 1, 600, 30, 30, 30]));
  ok('rules: one chip of the viewer\'s own, after the ready ones; the running one first', same(R.sleepChips(0, null), ready) && same(R.sleepChips(25, null), [...ready, 25]) && same(R.sleepChips(25, 40), [...ready, 40]) && same(R.sleepChips(25, 60), [...ready, 25]) && same(R.sleepChips(undefined, null), ready));
  ok('rules: a ready length does not take the own one\'s place', same(R.sleepUsed(60), { sleepLast: 60 }) && same(R.sleepUsed(25), { sleepLast: 25, sleepOwn: 25 }));
}

async function sheet() {
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('skip the browser part (no playwright)'); return; }
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.log('skip the browser part (no dist/)'); return; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-sleep-')); const CLIP = path.join(dir, 'clip.webm');
  try { execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=5', '-t', '240', '-c:v', 'libvpx', '-b:v', '60k', '-g', '10', CLIP]); } catch { console.log('skip the browser part (no ffmpeg)'); return; }
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webm': 'video/webm', '.wasm': 'application/wasm' };
  const web = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = p === '/clip.webm' ? CLIP : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const size = fs.statSync(f).size; const r = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); const a = r ? +r[1] : 0, b = r && r[2] ? Math.min(+r[2], size - 1) : size - 1;
    res.writeHead(r ? 206 : 200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'accept-ranges': 'bytes', 'content-length': b - a + 1, ...(r ? { 'content-range': `bytes ${a}-${b}/${size}` } : {}) }); if (!size) { res.end(); return; } fs.createReadStream(f, { start: a, end: b }).pipe(res); }).listen(0, '127.0.0.1'); await sleep(50);
  const BASE = `http://127.0.0.1:${web.address().port}`; const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  for (const lang of ['en', 'ar']) {
    const ctx = await br.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, colorScheme: 'dark', hasTouch: true, isMobile: true }); const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    await p.addInitScript((lang) => {
      if (!localStorage.getItem('kt.settings')) { localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', downloadDir: '/sdcard/Download', lang, uiMode: 'dark', playerPauseOverlay: false })); localStorage.setItem('kt.player', JSON.stringify({ resume: 'never', autoSubs: false })); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player.hint', '1'); }
      const any = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: any({ addListener: () => Promise.resolve({ remove() {} }), list: async () => ({ tasks: [] }), siblings: async () => ({ paths: [] }), filesList: async () => ({ exists: false, entries: [] }), mpvAvailable: async () => ({ available: false }), ffprobe: async () => ({ json: 'null' }) }) }, PluginHeaders: [] };
    }, lang);
    const play = async () => {
      await p.goto(`${BASE}/#/`); await sleep(800);
      for (let i = 0; i < 5; i++) { await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Clip', path: '/sdcard/Download/clip.webm' } })), `${BASE}/clip.webm`); if (await p.waitForSelector('.kt-player video.kt-video', { timeout: 3000 }).then(() => true, () => false)) break; }
      await p.waitForFunction(() => document.querySelector('.kt-video')?.currentTime > 0.2, null, { timeout: 15000 });
    };
    // (As a viewer does it: ⋮, then «Sleep timer».)
    const open = async () => {
      await p.evaluate(() => { document.querySelector('.kt-player').classList.remove('hide-ui'); document.querySelector('.kt-player [data-icon="more"]').click(); });
      await p.click(`.sheet[data-menu="more"] .dest-row:has-text("${lang === 'ar' ? 'مؤقت النوم' : 'Sleep timer'}")`); await p.waitForSelector('.sheet[data-menu="speed"] .kt-vs-sleep'); await sleep(400);
    };
    const close = async () => { await p.evaluate(() => document.querySelector('.sheet[data-menu="speed"] .sheet-head button, .sheet[data-menu="speed"] button[data-icon="x"], .sheet[data-menu="speed"] button[data-icon="close"]').click()); await p.waitForSelector('.sheet[data-menu="speed"]', { state: 'detached' }); };
    const st = () => p.evaluate(() => { const q = (s) => document.querySelector(`.sheet[data-menu="speed"] ${s}`); const P = JSON.parse(localStorage.getItem('kt.player')); const seen = (e) => !!e && e.offsetParent !== null;
      return { value: q('.kt-vs-sleep .kt-vs-val')?.textContent.replace(/[\u2066-\u2069]/g, ''), thumb: q('.kt-vs-sleep input[type=range]').value, left: q('.kt-sleep-left').textContent, start: seen(q('.kt-sleep-start')), cancel: seen(q('.kt-sleep-cancel')), chips: [...document.querySelectorAll('.kt-sleep-chips .chip')].map((c) => c.textContent), on: q('.kt-sleep-chips .chip.on')?.textContent ?? null, last: P.sleepLast, own: P.sleepOwn }; });
    const type = async (n) => { await p.click('.kt-vs-sleep .kt-vs-val'); await p.fill('.kt-vs-sleep .kt-vs-edit', String(n)); await p.press('.kt-vs-sleep .kt-vs-edit', 'Enter'); };
    const about = (left, min) => { const m = /^(\d+):(\d\d)$/.exec(left); const s = m ? +m[1] * 60 + +m[2] : -1; return s <= min * 60 && s > min * 60 - 8; };
    const shot = async (n) => { if (!SHOTS) return; await sleep(350); await p.evaluate(() => document.querySelectorAll('.toast').forEach((e) => e.remove())); await p.screenshot({ path: path.join(SHOTS, `sleep-${n}-${lang}.png`) }); };
    try {
      await play(); await open(); let s = await st(); const N = lang === 'ar' ? (n) => `${n} د` : (n) => `${n} min`;
      ok(`${lang}: opened: 30 minutes, «Start timer», nothing running, no extra chip`, s.value === N(30) && s.start && !s.cancel && s.left === '' && s.chips.length === 8 && !s.on, s);
      await shot('off-phone');
      await type(25); s = await st(); ok(`${lang}: 25 typed: shown, not running yet`, s.value === N(25) && s.thumb === '25' && s.start && s.left === '', s);
      await p.click('.kt-sleep-start'); s = await st(); ok(`${lang}: started: 25 minutes left, an extra chip pressed, «Cancel timer»`, about(s.left, 25) && s.on === N(25) && s.chips.length === 9 && !s.start && s.cancel && s.last === 25 && s.own === 25, s);
      await shot('on-phone');
      const box = await p.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); return { less: r('.kt-sleep-track [data-icon="minus"]').x, more: r('.kt-sleep-track [data-icon="plus"]').x, small: [...document.querySelectorAll('.kt-sleep-chips .chip, .kt-sleep-track button, .kt-sleep-acts button, .kt-vs-sleep .kt-vs-val')].filter((e) => e.offsetParent).map((e) => [e.textContent || e.dataset.icon, Math.round(e.getBoundingClientRect().width), Math.round(e.getBoundingClientRect().height)]).filter((x) => x[1] < 48 || x[2] < 48), wide: document.querySelector('.sheet[data-menu="speed"] .sheet-body').scrollWidth - document.querySelector('.sheet[data-menu="speed"] .sheet-body').clientWidth }; });
      ok(`${lang}: − stands where the slider starts`, lang === 'ar' ? box.less > box.more : box.less < box.more, box); ok(`${lang}: every target 48 px, nothing wider than the sheet`, !box.small.length && box.wide <= 0, box);
      if (SHOTS) { await p.setViewportSize({ width: 915, height: 412 }); await sleep(500); await p.evaluate(() => document.querySelector('.kt-sleep-head').scrollIntoView({ block: 'start' })); await shot('on-lying'); await p.evaluate(() => document.querySelector('.kt-sleep-acts').scrollIntoView({ block: 'end' })); await shot('on-lying-end'); await p.setViewportSize({ width: 412, height: 915 }); await sleep(500); }
      if (lang === 'en') {
        await p.fill('.kt-vs-sleep input[type=range]', '40'); s = await st(); ok('the slider let go at 40: the running timer is 40 minutes, its chip in the 25\'s place', about(s.left, 40) && s.on === N(40) && s.chips.length === 9 && s.own === 40, s);
        await p.click('.kt-sleep-track [data-icon="plus"]'); await p.click('.kt-sleep-track [data-icon="plus"]'); const mid = await st(); await sleep(800); s = await st();
        ok('+ twice: shown at once, set when the presses rest', mid.value === N(50) && mid.on === N(40) && about(s.left, 50) && s.on === N(50) && s.own === 50, [mid, s]);
        await type(900); s = await st(); ok('900 typed: 600 minutes, the thumb at its end', s.value === N(600) && s.thumb === '180' && about(s.left, 600), s);
        await type(27); s = await st(); ok('27 typed while running: 27 minutes', s.value === N(27) && about(s.left, 27), s);
        await p.click('.kt-sleep-cancel'); s = await st(); ok('cancelled: no time left, the length stays, «Start timer» again', s.left === '' && s.start && !s.cancel && s.value === N(27) && !s.on, s);
        await close(); await open(); s = await st(); ok('opened again: 27 minutes and its chip', s.value === N(27) && s.chips.includes(N(27)) && s.chips.length === 9 && !s.on, s);
        await p.click(`.kt-sleep-chips .chip:text-is("${N(60)}")`); s = await st(); ok('the 60 chip: running, the slider on 60, the own chip stays', about(s.left, 60) && s.value === N(60) && s.on === N(60) && s.chips.includes(N(27)), s);
        await p.click('.kt-sleep-chips .chip:text-is("End of episode")'); s = await st(); ok('the end of the episode: no time, both «Start timer» and «Cancel timer»', s.left === '' && s.on === 'End of episode' && s.start && s.cancel, s);
        await p.click('.kt-sleep-start'); await p.evaluate(() => { const now = Date.now; Date.now = () => now() + 61 * 60_000; }); await p.waitForFunction(() => document.querySelector('.kt-sleep-cancel')?.hidden, null, { timeout: 8000 }).catch(() => undefined);
        s = await st(); ok('the time is over with the menu open: the video paused, the menu says off', s.start && !s.cancel && s.left === '' && await p.evaluate(() => document.querySelector('.kt-video').paused), s);
        await p.reload(); await play(); await open(); s = await st(); ok('the app started again: 60 minutes and the 27 chip', s.value === N(60) && s.chips.includes(N(27)) && s.chips.length === 9, s);
      }
      ok(`${lang}: no page errors`, !errors.length, errors);
    } catch (e) { ok(`${lang}: ran`, false, [String(e).slice(0, 500), errors]); if (SHOTS) await p.screenshot({ path: path.join(os.tmpdir(), `sleep-fail-${lang}.png`) }).catch(() => undefined); }
    await ctx.close();
  }
  await br.close(); web.close(); fs.rmSync(dir, { recursive: true, force: true });
}

(async () => { rules(); if (process.argv[2] !== '--rules') await sheet(); console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0); })();
