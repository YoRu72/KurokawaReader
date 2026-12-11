// node tests/pcseek.cjs [en|ar]: a computer's player bars (src/player/pc/*), another player's transport. Pure: the
// chapter under a time and its place (seekMarks.rangesAt), the seek steps' choices and nudges, the volume track's
// boost scale, the quality's name. In a browser (1280 × 720, English and Arabic): the seek bar left to right in every
// language, 6 px, 8 under the pointer, 10 dragged, the dot only then; the pill over the pointer with the time, the
// chapter and «3/6», none on the dot; the seek-step buttons (a click seeks the step, a right-click opens the menu, its
// items and keys, Escape closes the menu alone, the menu inside the window); the tooltip with key caps after 500 ms;
// the volume (wheel, mute); the control row's three groups with nothing overlapping at 1280, 1000 and 800 px, the tools
// that do not fit left to the grid; no big play button; no yellow, amber or orange. Shots only with --shots <dir>.
const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const http = require('node:http'); const { execFileSync } = require('node:child_process'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src'); const DIST = path.join(__dirname, '..', 'dist');
const argv = process.argv.slice(2); const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const LANGS = argv.filter((a) => /^(en|ar)$/.test(a)); if (!LANGS.length) LANGS.push('en', 'ar');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 400)); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const end = () => { console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0); };
const load = (f) => { const o = esb.buildSync({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.css': 'text', '.woff2': 'empty', '.ttf': 'empty' } }); const m = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports, require); return m.exports; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 600000).unref();

(async () => {
  // ---- pure (the modules loaded in Node with a bare storage)
  const mem = new Map(); global.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  const M = load('player/seekMarks.ts');
  const chs = [{ start: 0, end: 30, title: 'Cold open' }, { start: 30, end: 120, title: 'Opening' }, { start: 120, end: 300, title: '' }];
  const nth = (n) => `Chapter ${n}`;
  ok('rangesAt: the chapter, its place and how many', JSON.stringify(M.rangesAt(chs, 45, nth)) === JSON.stringify({ name: 'Opening', n: 2, of: 3 }));
  ok('rangesAt: an untitled chapter by its number; none with no chapters', M.rangesAt(chs, 200, nth).name === 'Chapter 3' && M.rangesAt([], 5, nth) === null && M.chapterAt(chs, 10, nth) === 'Cold open');
  const SS = load('player/pc/seekStep.ts');
  ok('seek steps: the choices are another player\'s', JSON.stringify([...SS.SEEK_STEP_OPTIONS]) === '[1,3,5,10,15,30,60,90]');
  ok('seek steps: nudged to the next choice, kept within', SS.nudgeStep(10, 1) === 15 && SS.nudgeStep(10, -1) === 5 && SS.nudgeStep(90, 1) === 90 && SS.nudgeStep(1, -1) === 1 && SS.nudgeStep(12, 1) === 15 && SS.nudgeStep(12, -1) === 10);
  ok('seek steps: a value not offered falls back', SS.sanitizeSeekStep(7, 10) === 10 && SS.sanitizeSeekStep(30, 10) === 30);
  const V = load('player/pc/volume.ts');
  ok('volume: no boost — the track is the volume', V.fractionFromValue(0.5, 1) === 0.5 && V.valueFromFraction(0.5, 1) === 0.5);
  ok('volume: with the boost, 100 % at 64 % of the track, the top at its end', Math.abs(V.fractionFromValue(1, 2) - 0.64) < 1e-9 && Math.abs(V.fractionFromValue(2, 2) - 1) < 1e-9 && Math.abs(V.valueFromFraction(0.82, 2) - 1.5) < 1e-9);
  const C = load('player/pc/chrome.ts');
  ok('quality: named as another player names it', C.qualityLabel(1920, 1080) === '1080p' && C.qualityLabel(3840, 1600) === '4K' && C.qualityLabel(640, 360) === 'SD' && C.qualityLabel(0, 0) === null);
  ok('breakpoints: 1300, 1000, 600', C.BREAK.mid === 1300 && C.BREAK.compact === 1000 && C.BREAK.tight === 600);

  // ---- in a browser
  delete global.localStorage;
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('skip (no playwright)'); end(); return; }
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.log('FAIL no dist — npm run build first'); process.exit(1); }
  const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-pcseek-'));
  try { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=2', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=8000', '-t', '600', '-c:v', 'libvpx', '-b:v', '30k', '-g', '20', '-c:a', 'libopus', '-b:a', '8k', path.join(MEDIA, 'clip.webm')]); }
  catch { console.log('ffmpeg not available — skipped'); end(); return; }
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webm': 'video/webm' };
  const web = http.createServer((req, res) => {
    let q = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (q === '/') q = '/index.html';
    const f = q.startsWith('/media/') ? path.join(MEDIA, q.slice(7)) : path.join(DIST, q);
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const size = fs.statSync(f).size; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); const type = MIME[path.extname(f)] || 'application/octet-stream';
    if (range) { const x = Number(range[1]), y = range[2] ? Number(range[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${x}-${y}/${size}`, 'accept-ranges': 'bytes', 'content-length': y - x + 1 }); fs.createReadStream(f, { start: x, end: y }).pipe(res); return; }
    res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
  }).listen(0);
  const BASE = `http://127.0.0.1:${web.address().port}`;
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }); const errors = [];
  const ch = (a, b, title) => ({ start_time: String(a), end_time: String(b), tags: { title } });
  const CHAPTERS = [ch(0, 30, 'Cold open'), ch(30, 120, 'Opening'), ch(120, 300, 'Part A'), ch(300, 330, 'Eyecatch'), ch(330, 540, 'Part B'), ch(540, 600, 'Preview')];
  const warm = (c) => { const m = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?/.exec(c); if (!m || (m[4] !== undefined && Number(m[4]) < 0.05)) return false; const [r, g, b] = [+m[1], +m[2], +m[3]]; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx - mn < 40) return false; let hue = mx === r ? ((g - b) / (mx - mn)) * 60 : mx === g ? (2 + (b - r) / (mx - mn)) * 60 : (4 + (r - g) / (mx - mn)) * 60; if (hue < 0) hue += 360; return hue >= 20 && hue <= 65; };

  for (const lang of LANGS) {
    const tag = `pc ${lang}`;
    const ctx = await br.newContext({ viewport: { width: 1280, height: 720 }, colorScheme: 'dark' });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`${lang}: ${e.message}`));
    await p.addInitScript(([l, chs]) => {
      localStorage.setItem('kt.pc.starter', '1');
      window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: () => () => {}, ffprobe: async () => ({ streams: [], chapters: chs }), ffmpegAvailable: async () => ({ ok: false }), siblings: async () => [], listDir: async () => ({ entries: [] }) }, { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => undefined) });
      if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('kr.lang', l); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player.hint', '1');
        localStorage.setItem('kt.player', JSON.stringify({ autoSubs: false, resume: 'never', seekPreview: false }));
        localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', playerPauseOverlay: false, playerEngine: 'web' })); }
    }, [lang, CHAPTERS]);
    await p.goto(`${BASE}/#/`); await p.waitForTimeout(800);
    for (let i = 0; i < 5; i++) { await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Lantern Grove - 02', path: '/videos/Lantern Grove - 02.webm', meta: { title: 'Lantern Grove', season: 1, episode: 2 } } })), `${BASE}/media/clip.webm`); if (await p.waitForSelector('.kt-player', { timeout: 3000 }).then(() => true, () => false)) break; }
    await p.waitForFunction(() => document.querySelector('.kt-video')?.duration > 500 && document.querySelectorAll('.kt-seek .kt-chapter').length > 0, null, { timeout: 15000 }).catch(() => undefined);
    await p.evaluate(() => { const v = document.querySelector('.kt-video'); v.pause(); v.currentTime = 60; }); await sleep(600);
    const wake = async () => { await p.mouse.move(640, 300); await p.mouse.move(645, 305); await sleep(350); };
    const R = (sel) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; }, sel);
    await wake();
    const base = await p.evaluate(() => ({ pcx: document.querySelector('.kt-player').classList.contains('pcx'), dir: getComputedStyle(document.querySelector('.kt-seek')).direction, big: document.querySelector('.kt-ctr') ? getComputedStyle(document.querySelector('.kt-ctr')).display : 'none', title: document.querySelector('.pcx-title')?.textContent, sub: document.querySelector('.pcx-title2')?.textContent }));
    ok(`${tag}: the computer's bars; the seek bar left to right; no big play button`, base.pcx && base.dir === 'ltr' && base.big === 'none', base);
    ok(`${tag}: the title in two lines — the show, then its season and episode`, base.title === 'Lantern Grove' && /1/.test(base.sub || '') && /2/.test(base.sub || ''), base);
    const now = await R('.kt-time'); const sb = await R('.kt-seek'); const end0 = await R('.kt-time.end');
    ok(`${tag}: elapsed at the left of the bar, the length at its right`, now.x < sb.x && end0.x > sb.x + sb.w - 1, [now.x, sb.x, end0.x]);
    const track = () => p.evaluate(() => ({ h: Math.round(parseFloat(getComputedStyle(document.querySelector('.kt-played')).height)), dot: getComputedStyle(document.querySelector('.kt-knob')).opacity, d: Math.round(parseFloat(getComputedStyle(document.querySelector('.kt-knob')).width)) }));
    let tr = await track(); ok(`${tag}: the track 6 px, the dot hidden`, tr.h === 6 && tr.dot === '0', tr);
    // (Over «Part A», away from the dot.)
    const at = (f) => sb.x + f * sb.w;
    await p.mouse.move(at(0.35), sb.cy); await sleep(300); await p.mouse.move(at(0.35) + 1, sb.cy); await sleep(400);
    tr = await track(); ok(`${tag}: under the pointer the track 8 px, the dot shown at 19 px`, tr.h === 8 && tr.dot === '1' && tr.d === 19, tr);
    const pill = () => p.evaluate(() => { const e = document.querySelector('.pcx-pill'); if (!e || e.hidden) return null; const r = e.getBoundingClientRect(); const k = document.querySelector('.kt-seek').getBoundingClientRect(); return { t: e.querySelector('.pcx-pill-t')?.textContent, chap: e.querySelector('.kt-pill-chap')?.textContent, n: e.querySelector('.pcx-pill-n')?.textContent, above: k.top + k.height / 2 - r.bottom, cx: r.left + r.width / 2 }; });
    let pl = await pill(); ok(`${tag}: the pill — the time, «Part A», «3/6» — 36 px over the track`, !!pl && /^3:3\d$/.test(pl.t || '') && pl.chap === 'Part A' && pl.n === '3/6' && pl.above >= 12 && pl.above <= 16, pl);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `pcseek-pill-${lang}.png`) });
    const kx = await R('.kt-knob'); await p.mouse.move(kx.cx + 4, sb.cy); await sleep(300); await p.mouse.move(kx.cx + 5, sb.cy); await sleep(300);
    ok(`${tag}: on the dot — no pill`, !(await pill()));
    // (Dragged: 10 px; let go at 80 %: there.)
    await p.mouse.move(at(0.5), sb.cy); await p.mouse.down(); await p.mouse.move(at(0.6), sb.cy, { steps: 4 }); await sleep(250);
    tr = await track(); ok(`${tag}: dragged — the track 10 px, the dot 22 px`, tr.h === 10 && tr.d === 22, tr);
    await p.mouse.move(at(0.8), sb.cy, { steps: 4 }); await p.mouse.up(); await sleep(400);
    const t80 = await p.evaluate(() => document.querySelector('.kt-video').currentTime); ok(`${tag}: let go at 80 % — playback there`, Math.abs(t80 - 480) < 8, t80);
    const kp = await p.evaluate(() => parseFloat(document.querySelector('.kt-played').style.width)); ok(`${tag}: the played part drawn to there`, Math.abs(kp - 80) < 2, kp);
    await p.mouse.move(640, 300); await sleep(300);
    // (The seek steps.)
    await p.evaluate(() => { document.querySelector('.kt-video').currentTime = 100; }); await sleep(400); await wake();
    const bk = await R('.pcx-step[data-dir="back"]'); const fw = await R('.pcx-step[data-dir="forward"]'); const pp = await R('.kt-play');
    ok(`${tag}: back, play, forward left to right; 56 / 64 px`, bk.x < pp.x && pp.x < fw.x && Math.round(bk.w) === 56 && Math.round(pp.w) === 64, [bk, pp, fw]);
    ok(`${tag}: the step's numbered picture`, await p.evaluate(() => /seek-back-10\.png$/.test(document.querySelector('.pcx-step[data-dir="back"] img').src)));
    await p.mouse.click(bk.cx, bk.cy); await sleep(400);
    let tm = await p.evaluate(() => document.querySelector('.kt-video').currentTime); ok(`${tag}: a click on back seeks 10 s back`, Math.abs(tm - 90) < 1.5, tm);
    await p.mouse.click(fw.cx, fw.cy); await sleep(400); tm = await p.evaluate(() => document.querySelector('.kt-video').currentTime); ok(`${tag}: a click on forward seeks 10 s on`, Math.abs(tm - 100) < 1.5, tm);
    await p.mouse.click(bk.cx, bk.cy, { button: "right" }); await sleep(500);
    const menu = await p.evaluate(() => { const m = document.querySelector('.pcx-step-menu'); if (!m) return null; const r = m.getBoundingClientRect(); return { items: [...m.querySelectorAll('.pcx-menu-item')].map((b) => b.querySelector('.pcx-menu-label').textContent), kbd: m.querySelectorAll('kbd').length, l: r.left, r: r.right, dir: m.dir }; });
    ok(`${tag}: right-click — the menu: a frame, 3 s, 60 s, with their keys, inside the window`, !!menu && menu.items.length === 3 && /3/.test(menu.items[1]) && /60/.test(menu.items[2]) && menu.kbd >= 4 && menu.l >= 7.5 && menu.r <= 1272.5 && menu.dir === (lang === 'ar' ? 'rtl' : 'ltr'), menu);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `pcseek-menu-${lang}.png`) });
    await p.click('.pcx-step-menu .pcx-menu-cog'); await sleep(200);
    const edit = await p.evaluate(() => [...document.querySelectorAll('.pcx-menu-edit')].map((r) => r.querySelector('.pcx-menu-val').textContent));
    ok(`${tag}: behind the cog — the three steps (10, 3, 60)`, edit.length === 3 && /10/.test(edit[0]) && /3/.test(edit[1]) && /60/.test(edit[2]), edit);
    await p.click('.pcx-menu-edit[data-step="seekStepBack"] .pcx-stepper:last-of-type'); await sleep(200);
    const st = await p.evaluate(() => ({ pref: JSON.parse(localStorage.getItem('kt.player') || '{}').seekStepBack, img: document.querySelector('.pcx-step[data-dir="back"] img').src }));
    ok(`${tag}: a step made longer — kept, the button's picture follows (15)`, st.pref === 15 && /seek-back-15\.png$/.test(st.img), st);
    await p.keyboard.press('Escape'); await sleep(300);
    ok(`${tag}: Escape closes the menu alone, the player stays`, !(await p.$('.pcx-step-menu')) && !!(await p.$('.kt-player')));
    await p.evaluate(() => { const o = JSON.parse(localStorage.getItem('kt.player') || '{}'); o.seekStepBack = 10; localStorage.setItem('kt.player', JSON.stringify(o)); });
    // (The tooltip: play, with its keys.)
    await p.mouse.move(pp.cx, pp.cy); await sleep(250); ok(`${tag}: no tooltip before 500 ms`, !(await p.$('.pcx-tip.on')));
    await sleep(500); const tip = await p.evaluate(() => { const e = document.querySelector('.pcx-tip.on'); if (!e) return null; const r = e.getBoundingClientRect(); return { text: e.textContent, kbd: [...e.querySelectorAll('kbd')].map((k) => k.textContent), bottom: r.bottom, l: r.left }; });
    ok(`${tag}: the tooltip — Play, its keys as caps, over the button`, !!tip && tip.kbd.includes('K') && tip.bottom <= pp.y && tip.l >= 8, tip);
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `pcseek-tip-${lang}.png`) });
    // (The volume.)
    const vt = await R('.pcx-vol-track'); await p.mouse.move(vt.cx, vt.cy); await p.mouse.wheel(0, 100); await sleep(200);
    const v1 = await p.evaluate(() => document.querySelector('.kt-video').volume); ok(`${tag}: the wheel on the volume lowers it 5 %`, Math.abs(v1 - 0.95) < 0.011, v1);
    await p.click('.pcx-mute'); await sleep(150); const mu = await p.evaluate(() => ({ m: document.querySelector('.kt-video').muted, v: document.querySelector('.pcx-vol-track').getAttribute('aria-valuenow') })); ok(`${tag}: mute — the track at 0`, mu.m && mu.v === '0', mu); await p.click('.pcx-mute');
    // (No yellow, amber or orange in the bars.)
    await wake(); const cols = await p.evaluate(() => [...document.querySelectorAll('.kt-top, .kt-top *, .kt-bottom, .kt-bottom *, .pcx-tip')].flatMap((e) => { const s = getComputedStyle(e); return [s.color, s.backgroundColor, s.borderTopColor]; }));
    ok(`${tag}: nothing yellow, amber or orange`, !cols.some(warm), cols.filter(warm).slice(0, 4));
    // (The row's three groups at 1280, 1000, 800: nothing overlapping, nothing outside.)
    for (const W of [1280, 1000, 800]) {
      await p.setViewportSize({ width: W, height: 720 }); await sleep(500); await wake();
      const g = await p.evaluate(() => { const row = document.querySelector('.pcx-row').getBoundingClientRect(); const els = [...document.querySelectorAll('.pcx-row button, .pcx-row .pcx-vol-track')].filter((e) => e.getBoundingClientRect().width > 0).map((e) => { const r = e.getBoundingClientRect(); return { n: e.dataset.ctl || e.getAttribute('aria-label'), l: r.left, r: r.right }; });
        const hit = []; for (const a of els) for (const b of els) if (a !== b && a.l < b.r - 0.5 && b.l < a.r - 0.5) hit.push(`${a.n}|${b.n}`);
        return { hit, out: els.filter((e) => e.l < row.left - 0.5 || e.r > row.right + 0.5).map((e) => e.n), left: [...document.querySelectorAll('.pcx-out')].map((e) => e.dataset.ctl), cls: document.querySelector('.kt-player').className }; });
      ok(`${tag} ${W}: no two controls of the row overlap, none outside (left to the grid: ${g.left.join(',') || 'none'})`, !g.hit.length && !g.out.length, g);
      if (W === 800) ok(`${tag} 800: compact — play 56 px`, /pcx-compact/.test(g.cls) && Math.round((await R('.kt-play')).w) === 56);
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `pcseek-row${W}-${lang}.png`) });
    }
    await ctx.close();
  }
  ok('no page errors', !errors.length, errors);
  await br.close(); web.close(); end();
})().catch((e) => { console.log('FAIL', e.stack || e); process.exit(1); });
