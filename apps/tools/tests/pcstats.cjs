// node tests/pcstats.cjs [--shots <dir>] — P11 on a computer: the playback stats over the picture and Settings → Player
// in another player's thirteen pages. With fakes only (the desktop bridge a stand-in).
//   · alone: the stats rows for mpv (codecs, decoder, bitrates, «decode / output» drops, cache) and for the web view
//     (HTML5, dropped of all frames); the black-screen and stuck-load checks off when their settings are;
//   · the player (en, ar dark; en light): Ctrl+I shows the stats 24 px from the start and 80 px from the top, at most
//     320 px, never under the pointer; the engine, the picture's size, the speed and the volume read; Ctrl+I again
//     takes them away; «Show playback stats when a video opens» shows them at once;
//   · a click on the picture: plays or pauses by default; with «A click on the picture → Shows or hides the controls»
//     the bars go and come back and the video plays on;
//   · Settings → Player (en, ar): the thirteen pages in the rail in order, each shown by its address; every on/off a
//     switch (role=switch); nothing yellow, amber or orange; Arabic laid out right to left; the click setting stored.
// KT_CLIP=<file> plays that file instead of the repository's clip (screenshots).
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const esb = require('esbuild');
const DIST = path.join(__dirname, '..', 'dist'); const SRC = path.join(__dirname, '..', 'src');
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })();
const CLIP = process.env.KT_CLIP || path.join(__dirname, 'fixtures', 'clip-320x180.webm');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 420000).unref();
const shot = async (p, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await p.waitForTimeout(400); await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
const SUBS = ['appearance', 'layout', 'seekbar', 'gestures', 'controls', 'playback', 'skipping', 'upnext', 'chapters', 'subtitles', 'sound', 'decoding', 'recovery'];
/** A colour in the yellow-to-orange band (hue 20–65°, saturated enough to read as such). */
const warm = (c) => { const m = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/.exec(c); if (!m || m[4] === '0') return false; const [r, g, b] = [m[1], m[2], m[3]].map(Number); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx - mn < 60) return false;
  const hh = mx === r ? ((g - b) / (mx - mn)) * 60 : mx === g ? (2 + (b - r) / (mx - mn)) * 60 : (4 + (r - g) / (mx - mn)) * 60; const hue = (hh + 360) % 360; return hue >= 20 && hue <= 65; };

(async () => {
  // ---- alone (the strings module reads the language kept: a stand-in store)
  globalThis.localStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
  const S = await load('player/stats.ts'); const R = await load('player/recovery.ts');
  const base0 = { w: 1920, h: 1080, fps: 23.976, ahead: 12.34, audio: 'Japanese', sub: null, rate: 1.25, level: 0.8, muted: true };
  const mpvRows = Object.fromEntries(S.statsRows({ ...base0, engine: 'mpv', vcodec: 'hevc', acodec: 'aac', hwdec: 'vaapi', vbr: 4_200_000, abr: 128_000, dropDec: 2, dropVo: 5, cache: 87 }));
  ok('mpv rows: engine, size, rate, codecs, decoder, bitrates, drops (decode / output), cache, tracks, speed, volume', mpvRows.Engine === 'mpv' && mpvRows.Resolution === '1920×1080' && mpvRows['Frame rate'] === '23.98 fps' && mpvRows['Video codec'] === 'hevc' && mpvRows['Audio codec'] === 'aac' && mpvRows['Hardware decoding'] === 'vaapi'
    && mpvRows['Video bitrate'] === '4.20 Mbps' && mpvRows['Audio bitrate'] === '128 kbps' && mpvRows['Dropped (decode / output)'] === '2 / 5' && mpvRows.Cache === '87%' && mpvRows['Subtitle track'] === 'Off' && mpvRows.Speed === '1.25×' && mpvRows.Volume === '80% · muted', mpvRows);
  const webRows = Object.fromEntries(S.statsRows({ ...base0, engine: 'webff', fps: null, dropped: 3, frames: 900, muted: false, sub: 'English' }));
  ok('web rows: HTML5 + ffmpeg, dropped of all frames, no mpv-only rows, no rate unmeasured', webRows.Engine === 'HTML5 + ffmpeg' && webRows['Dropped frames'] === '3 / 900' && !('Video codec' in webRows) && !('Frame rate' in webRows) && webRows['Subtitle track'] === 'English' && webRows['Buffered ahead'] === '12.3 s', webRows);
  const run = (o, n) => { let now = 0; const r = new R.Recovery({ now: () => now, network: true, ...o }); r.started = true; const out = []; for (let i = 0; i < n; i++) { now += 1000; out.push(r.tick({ pos: i, buffered: i + 5, readyState: 4, paused: false, waiting: false, hidden: false, w: 0, h: 0, dur: 30 })); } return out.filter(Boolean); };
  ok('black screen: asked again after 6 s by default, not when switched off', run({}, 8).some((s) => s.why === 'black') && !run({ black: false }, 12).length);
  const stuck = (o) => { let now = 0; const r = new R.Recovery({ now: () => now, network: true, ...o }); const out = []; for (let i = 0; i < 20; i++) { now += 1000; out.push(r.tick({ pos: 0, buffered: 0, readyState: 0, paused: false, waiting: true, hidden: false, w: 0, h: 0, dur: 0 })); } return out.filter(Boolean); };
  ok('stuck on load: asked again after 18 s by default, not when switched off', stuck({}).some((s) => s.why === 'stuck') && !stuck({ stuck: false }).some((s) => s.why === 'stuck'), [stuck({}), stuck({ stuck: false })]);

  // ---- the app
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    const f = p === '/clip' ? CLIP : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webm': 'video/webm', '.mp4': 'video/mp4', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream';
    const size = fs.statSync(f).size; const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    if (m && /^video/.test(type)) { const a = Number(m[1]); const b = m[2] ? Number(m[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
    res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
  }).listen(0); const base = `http://127.0.0.1:${web.address().port}`;
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctxOf = async (lang, theme = 'dark', prefs = {}) => {
    const ctx = await br.newContext({ viewport: { width: 1280, height: 720 }, colorScheme: theme });
    await ctx.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.fulfill({ status: 404, body: '' })));
    await ctx.addInitScript(([lang, theme, prefs]) => {
      if (!localStorage.getItem('seeded')) { localStorage.setItem('seeded', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang, uiMode: theme, playerPauseOverlay: false })); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player.hint', '1'); localStorage.setItem('kt.player', JSON.stringify({ resume: 'never', ...prefs })); }
      const any = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : async () => undefined) });
      window.kurokawaTools = any({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: (cb) => { cb([]); return () => {}; }, on: () => () => {}, defaultDir: async () => '/d' });
    }, [lang, theme, prefs]);
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
    await p.goto(`${base}/#/`); await p.waitForTimeout(800);
    return { ctx, p };
  };
  const play = async (p) => { await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Harbour Lights S01E01', meta: { title: 'Harbour Lights', season: 1, episode: 1 } } })), `${base}/clip`); await p.waitForSelector('.kt-player.pcx video', { timeout: 15000 }); await p.waitForFunction(() => document.querySelector('.kt-player video')?.videoWidth > 0, null, { timeout: 10000 }).catch(() => undefined); await p.waitForTimeout(600); };
  const stats = (p) => p.evaluate(() => { const e = document.querySelector('.kt-player .kt-stats'); if (!e) return null; const r = e.getBoundingClientRect(); const pr = document.querySelector('.kt-player').getBoundingClientRect();
    return { left: Math.round(r.left - pr.left), right: Math.round(pr.right - r.right), top: Math.round(r.top - pr.top), w: Math.round(r.width), pe: getComputedStyle(e).pointerEvents, head: e.querySelector('.kt-stats-head')?.textContent, rows: Object.fromEntries([...e.querySelectorAll('.kt-stats-row')].map((x) => [x.querySelector('dt').textContent, x.querySelector('dd').textContent])) }; });

  for (const [lang, theme] of [['en', 'dark'], ['ar', 'dark'], ['en', 'light']]) {
    const T = `${lang} ${theme}:`; const { ctx, p } = await ctxOf(lang, theme);
    await play(p); await p.mouse.move(640, 300); await p.mouse.move(650, 310); await p.waitForTimeout(200);
    await p.keyboard.press('Control+KeyI'); await p.waitForSelector('.kt-player .kt-stats-row', { timeout: 5000 }).catch(() => undefined); await p.waitForTimeout(1300);
    const s = await stats(p);
    ok(`${T} Ctrl+I shows the stats, 24 px from the ${lang === 'ar' ? 'right' : 'left'}, 80 px from the top, ≤ 320 px, never under the pointer`, !!s && (lang === 'ar' ? s.right : s.left) === 24 && s.top === 80 && s.w <= 320 && s.pe === 'none', s);
    const v = s ? Object.values(s.rows) : [];
    ok(`${T} the engine (HTML5), the picture's size, the speed and the volume read; the key said in the head`, !!s && v.includes('HTML5') && v.some((x) => /^\d+×\d+$/.test(x)) && v.includes('1.00×') && v.some((x) => /^\d+%/.test(x)) && /Ctrl\+I/.test(s.head ?? ''), s);
    await shot(p, `stats-${lang}-${theme}`);
    await p.keyboard.press('Control+KeyI'); await p.waitForTimeout(300);
    ok(`${T} Ctrl+I again takes them away`, !(await stats(p)));
    ok(`${T} no page errors`, !p.errs.length, p.errs); await ctx.close();
  }
  { const { ctx, p } = await ctxOf('en', 'dark', { statsAtOpen: true }); await play(p); await p.waitForSelector('.kt-player .kt-stats', { timeout: 5000 }).catch(() => undefined);
    ok('«Show playback stats when a video opens»: shown at once', !!(await stats(p))); await ctx.close(); }
  // ---- a click on the picture
  for (const mode of ['playpause', 'controls']) {
    const { ctx, p } = await ctxOf('en', 'dark', mode === 'controls' ? { pcClick: 'controls' } : {}); await play(p);
    await p.evaluate(() => { const v = document.querySelector('.kt-player video'); v.muted = true; return v.play(); }).catch(() => undefined); await p.waitForTimeout(300);
    await p.mouse.move(600, 360); await p.mouse.move(610, 370); await p.waitForTimeout(200);
    const st = () => p.evaluate(() => ({ paused: document.querySelector('.kt-player video').paused, hidden: document.querySelector('.kt-player').classList.contains('hide-ui') }));
    const a = await st(); await p.mouse.click(610, 370); await p.waitForTimeout(500); const b = await st(); await p.mouse.click(610, 370); await p.waitForTimeout(400); const c = await st();
    if (mode === 'playpause') ok('click (default): pauses, then plays again', !a.paused && b.paused && !c.paused, [a, b, c]);
    else ok('click set to the controls: the bars hidden, then shown; the video plays on', !a.hidden && b.hidden && !c.hidden && !a.paused && !b.paused && !c.paused, [a, b, c]);
    ok(`click ${mode}: no page errors`, !p.errs.length, p.errs); await ctx.close();
  }
  // ---- Settings → Player
  for (const lang of ['en', 'ar']) {
    const { ctx, p } = await ctxOf(lang);
    await p.goto(`${base}/#/settings/player`); await p.waitForSelector('#player .pp-part', { state: 'attached', timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(500);
    const rail = await p.$$eval('.kset-rail [data-sec^="player/"]', (es) => es.map((e) => e.dataset.sec.slice(7)));
    ok(`settings ${lang}: the thirteen pages in the rail, in order`, JSON.stringify(rail) === JSON.stringify(SUBS), rail);
    ok(`settings ${lang}: the Player opens at Appearance`, await p.$eval('#player .set-sub[data-sub="appearance"]', (e) => !e.hidden));
    const bad = [];
    for (const sub of SUBS) {
      await p.click(`.kset-rail [data-sec="player/${sub}"]`); await p.waitForTimeout(350);
      const r = await p.evaluate((sub) => { const sec = document.querySelector(`#player .set-sub[data-sub="${sub}"]`); const shown = [...document.querySelectorAll('#player .set-sub')].filter((e) => !e.hidden).map((e) => e.dataset.sub);
        const boxes = [...sec.querySelectorAll('input[type=checkbox]')].filter((i) => i.offsetParent || i.closest('label')?.offsetParent);
        const cols = [...sec.querySelectorAll('*')].flatMap((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor]);
        return { shown, hash: location.hash, rows: sec.querySelectorAll('.row, .switch-row').length, notSwitch: boxes.filter((i) => i.getAttribute('role') !== 'switch' && !i.closest('.pp-layout')).map((i) => i.closest('label, .row, .dest-row')?.textContent?.slice(0, 40)), cols, rtl: getComputedStyle(sec).direction === 'rtl' }; }, sub);
      const warmCols = r.cols.filter(warm);
      if (r.shown.join() !== sub || !r.hash.endsWith(`/player/${sub}`) || !r.rows || r.notSwitch.length || warmCols.length || r.rtl !== (lang === 'ar')) bad.push({ sub, ...r, cols: warmCols });
      await shot(p, `settings-player-${sub}-${lang}`);
    }
    ok(`settings ${lang}: each page shown by its address, with rows; every on/off a switch; nothing yellow, amber or orange; ${lang === 'ar' ? 'right to left' : 'left to right'}`, !bad.length, bad);
    if (lang === 'en') {
      await p.click('.kset-rail [data-sec="player/gestures"]'); await p.waitForTimeout(300);
      const btn = p.locator('#player .set-sub[data-sub="gestures"] [data-g="doubleTapSeek"] .row', { hasText: 'A click on the picture' }).locator('.pick-btn');
      await btn.click(); await p.waitForTimeout(300); await p.locator('.sheet .dest-row, .sheet [role="option"], .sheet button', { hasText: 'Shows or hides the controls' }).first().click(); await p.waitForTimeout(300);
      ok('settings en: «A click on the picture» → «Shows or hides the controls» stored', (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player')).pcClick)) === 'controls');
    }
    ok(`settings ${lang}: no page errors`, !p.errs.length, p.errs); await ctx.close();
  }
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
