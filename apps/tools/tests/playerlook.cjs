// node tests/playerlook.cjs [--shots <dir>]: the player's look (src/player/look.ts, quick.ts, advisory.ts,
// iconStore.ts). Alone: the clock's text (digits 0–9, 12/24-hour), «ends at» at the speed, the wait to the next tick,
// the seek bar's measures as the root's markers, the title's order, HDR / HDR10+ / DV from mpv's transfer or the
// names, the fine zoom's stops, the last seconds' range, the advisory's answer read (made-up data). In a browser (a
// computer 1258 wide and a phone 390 wide, English; Arabic once): the full-screen clock with «Ends at», kept while the
// bars hide; the seek bar's height, dot and colour; the title's size and the episode first; the HDR chip; the
// Auto-skip panel's switches kept in Settings; the shapes' panel (2.39:1, the fine zoom); a last-seconds clip asked
// with or without the subtitle; the advisory card from a stand-in answer (no site is asked) and «Not for this title»;
// a picture of your own on the play button; the pill saying a step (the old flash gone). Nothing yellow or orange.
const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const http = require('node:http'); const { execFileSync } = require('node:child_process'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src'); const DIST = path.join(__dirname, '..', 'dist');
const argv = process.argv.slice(2); const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ls = {}; globalThis.localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } };
globalThis.document = { documentElement: { lang: 'en', classList: { contains: () => false } } };
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'error' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
function end() { console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0); }
// (A warm hue — yellow, amber, orange — strongly coloured: not allowed.)
const warm = (c) => { const m = /rgba?\((\d+), (\d+), (\d+)/.exec(c || ''); if (!m) return false; const [r, g, b] = m.slice(1, 4).map(Number); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx - mn < 40) return false; let hh = 0; if (mx === r) hh = ((g - b) / (mx - mn)) * 60; else if (mx === g) hh = (2 + (b - r) / (mx - mn)) * 60; else hh = (4 + (r - g) / (mx - mn)) * 60; if (hh < 0) hh += 360; return hh >= 20 && hh <= 65; };
const ADV = { data: { title: { certificate: { rating: 'TV-14' }, parentsGuide: { categories: [{ category: { text: 'Sex & Nudity' }, severity: { text: 'None' } }, { category: { text: 'Violence & Gore' }, severity: { text: 'Moderate' } }, { category: { text: 'Profanity' }, severity: { text: 'Mild' } }, { category: { text: 'Frightening & Intense Scenes' }, severity: { text: 'Severe' } }] } } } };

(async () => {
  // ---- alone
  const L = await load('player/look.ts'); const Q = await load('player/quick.ts'); const A = await load('player/advisory.ts');
  const d = new Date(2026, 0, 2, 21, 5, 9);
  ok('clock: 24-hour «21:05», 12-hour «9:05 PM», seconds «21:05:09»', L.clockText(d, '24h', false, 'en') === '21:05' && /^9:05\sPM$/.test(L.clockText(d, '12h', false, 'en')) && L.clockText(d, '24h', true, 'en') === '21:05:09', [L.clockText(d, '24h', false, 'en'), L.clockText(d, '12h', false, 'en')]);
  ok('clock: Arabic written with digits 0–9', /^[0-9:\s؀-ۿ‏؜]+$/.test(L.clockText(d, '24h', false, 'ar')) && /21:05/.test(L.clockText(d, '24h', false, 'ar')), L.clockText(d, '24h', false, 'ar'));
  const now = d.getTime();
  ok('ends at: 40 s left at 1× → 40 s on; at 2× → 20 s', L.endsAt(now, 60, 20, 1).getTime() === now + 40000 && L.endsAt(now, 60, 20, 2).getTime() === now + 20000);
  ok('ends at: nothing with no length, at the end, or at speed 0', L.endsAt(now, NaN, 1) === null && L.endsAt(now, 60, 60) === null && L.endsAt(now, 60, 1, 0) === null);
  ok('the next tick: the next minute, or the next second', L.msToTick(61000, false) === 59000 && L.msToTick(61250, true) === 750);
  ok('clock size kept within 11–24 px (13 by default)', L.clockSize(40) === 24 && L.clockSize(2) === 11 && L.clockSize('x') === 13);
  { const ds = {}; const props = {}; const root = { dataset: ds, style: { setProperty: (k, v) => { props[k] = v; }, removeProperty: (k) => { delete props[k]; } } };
    L.applyLook(root, { seekHeight: 20, seekDot: 4, seekDotShape: 'square', seekDotHover: false, seekColor: '#4fc3f7', seekBuffered: false, seekBufOpacity: 50, titleScale: 1.3 });
    ok('seek bar: height kept to 14 px, the dot to 8 px, square, always shown, its colour, no loaded part, 50 %', ds.seekh === '1' && props['--kt-seek-h'] === '14px' && props['--kt-seek-d'] === '8px' && ds.dot === 'square' && ds.dotalways === '1' && props['--kt-seek-c'] === '#4fc3f7' && ds.nobuf === '1' && props['--kt-buf-a'] === '0.5' && props['--kt-title-scale'] === '1.3', { ds, props });
    L.applyLook(root, { seekHeight: 0, seekDot: 0, seekColor: 'red', seekBuffered: true });
    ok('seek bar: 0 → the style\'s own, a colour not #hex left out', !ds.seekh && !ds.seekd && !('--kt-seek-h' in props) && !ds.seekc && !ds.nobuf && ds.dot === 'circle', { ds, props }); }
  ok('title: the show first, or the episode first', L.titleOrder('Show', 'S1 · E2', true).join('|') === 'Show|S1 · E2' && L.titleOrder('Show', 'S1 · E2', false).join('|') === 'S1 · E2|Show' && L.titleOrder('Film', '', false).join('|') === 'Film|');
  ok('HDR: mpv\'s pq → HDR; with DV in the name → DV; HDR10+ → HDR10+', L.hdrLabel('pq') === 'HDR' && L.hdrLabel('pq', 'Show.S01E01.2160p.DV.HEVC') === 'DV' && L.hdrLabel('hlg', 'x HDR10+ y') === 'HDR10+');
  ok('HDR: mpv saying SDR wins over a name; no transfer known → the name', L.hdrLabel('bt.1886', 'Show HDR') === null && L.hdrLabel(null, 'Show.2160p.HDR.mkv') === 'HDR' && L.hdrLabel(null, 'Show.1080p.mkv') === null && L.hdrLabel(null, 'Show.DoVi.mkv') === 'DV');
  ok('fine zoom: a fortieth of a stop (±1.7 %), in the pinch\'s range — under 100 % kept (not jumping to 100 %), never under 50 % or over 800 %', Math.abs(Q.zoomStep(1, 1) - 1.017) < 0.001 && Math.abs(Q.zoomStep(1, -1) - 0.983) < 0.001 && Math.abs(Q.zoomStep(0.6, 1) - 0.61) < 0.001 && Q.zoomStep(0.5, -1) === 0.5 && Q.zoomStep(8, 1) === 8 && Q.zoomStep(6, 1) > 6, [Q.zoomStep(1, -1), Q.zoomStep(0.6, 1), Q.zoomStep(6, 1)]);
  ok('last seconds: 30 s before now; from 0 when less has played; nothing under 1 s', JSON.stringify(Q.lastRange(100, 30)) === '{"a":70,"b":100}' && JSON.stringify(Q.lastRange(12, 30)) === '{"a":0,"b":12}' && Q.lastRange(0.5, 30) === null);
  { const a = A.parseAdvisory(ADV);
    ok('advisory: the rating; «none» left out; the strongest first', a.rating === 'TV-14' && a.items.map((x) => `${x.cat}:${x.sev}`).join() === 'fright:severe,violence:moderate,profanity:mild', a);
    ok('advisory: an empty or strange answer → nothing', A.parseAdvisory({}) === null && A.parseAdvisory(null) === null && A.parseAdvisory({ data: { title: {} } }).items.length === 0); }
  ok('advisory: «Not for this title» kept, cleared', (A.ignoreTitle('tt0000777'), A.isIgnored('tt0000777')) && (A.clearIgnored(), !A.isIgnored('tt0000777')));
  { const K = await load('player/keyTable.ts'); const t = K.keysOf({});
    ok('keys: the fine zoom Alt+↑/↓, a last-seconds clip Alt+C, RTX HDR Ctrl+Alt+H, RTX SR Ctrl+Alt+U, HDR to SDR Ctrl+Alt+D', t.panUp[0] === 'Alt+ArrowUp' && t.panDown[0] === 'Alt+ArrowDown' && t.clipLast[0] === 'Alt+KeyC' && t.rtxHdr[0] === 'Ctrl+Alt+KeyH' && t.rtxVsr[0] === 'Ctrl+Alt+KeyU' && t.hdrToSdr[0] === 'Ctrl+Alt+KeyD');
    const all = Object.values(t).flat(); ok('keys: none used twice', new Set(all).size === all.length, all.filter((k, i) => all.indexOf(k) !== i)); }

  // ---- in a browser
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('skip the browser part (no playwright)'); end(); return; }
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.log('no dist/ — run npm run build first'); end(); return; }
  const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-playerlook-'));
  try { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'mandelbrot=size=640x360:rate=10', '-f', 'lavfi', '-i', 'sine=frequency=440', '-map', '0:v', '-map', '1:a', '-t', '60', '-c:v', 'libvpx', '-b:v', '200k', '-g', '10', '-c:a', 'libopus', '-b:a', '16k', path.join(MEDIA, 'clip.webm')]); }
  catch { console.log('ffmpeg not available — skipped the browser part'); end(); return; }
  fs.writeFileSync(path.join(MEDIA, 'line.vtt'), 'WEBVTT\n\n00:00:00.000 --> 00:01:00.000\nA made-up line\n');
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webm': 'video/webm', '.vtt': 'text/vtt' };
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    const f = p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : path.join(DIST, p);
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const size = fs.statSync(f).size; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); const type = MIME[path.extname(f)] || 'application/octet-stream';
    if (range) { const a = Number(range[1]), b = range[2] ? Number(range[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
    res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
  }).listen(0);
  const BASE = `http://127.0.0.1:${web.address().port}`;
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }); const errors = [];
  const page = async (kind, lang, o = {}) => {
    const ctx = await br.newContext({ viewport: kind === 'pc' ? { width: 1258, height: 760 } : { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, colorScheme: 'dark', ...(kind === 'phone' ? { hasTouch: true } : {}) }); const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`${kind} ${lang}: ${e.message}`));
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    await p.addInitScript(([k, l, ex, adv]) => {
      // (Every request the app makes goes through this stand-in: the title database's answer made up, the rest refused.)
      window.__asked = []; const httpStub = async (o) => { window.__asked.push(o.url); return /graphql\.imdb\.com/.test(o.url) ? { status: 200, url: o.url, headers: {}, body: JSON.stringify(adv) } : { status: 404, url: o.url, headers: {}, body: '' }; };
      if (k === 'pc') { localStorage.setItem('kt.pc.starter', '1'); window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: () => () => {}, http: httpStub }, { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => undefined) }); }
      else { const plugin = new Proxy({ addListener: () => ({ remove: () => undefined }), list: async () => ({ tasks: [] }), mpvAvailable: async () => ({ available: false }), httpRequest: httpStub }, { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => ({})) }); window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] }; }
      if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('kr.lang', l); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player.hint', '1'); localStorage.setItem('kt.player', JSON.stringify({ autoSubs: false, resume: 'never', controlsTimeout: 30, ...(ex.prefs || {}) })); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'tv'], playerWith: 'app', playerPauseOverlay: false, ...(ex.settings || {}) })); if (ex.icons) localStorage.setItem('kt.player.icons', JSON.stringify(ex.icons)); }
    }, [kind, lang, o, ADV]);
    await p.goto(`${BASE}/#/`); await p.waitForTimeout(800);
    return { p, ctx };
  };
  const META = { imdbId: 'tt0000777', season: 1, episode: 3, title: 'Lantern Bay', quality: '2160p HDR10+' };
  const play = async (p, name = 'Lantern Bay · S01E03 · 2160p HDR10+') => {
    for (let i = 0; i < 5; i++) { await p.evaluate(([u, n, m]) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: n, meta: m } })), [`${BASE}/media/clip.webm`, name, META]); if (await p.waitForSelector('.kt-player video.kt-video', { timeout: 3000 }).then(() => true, () => false)) break; }
    await p.waitForFunction(() => document.querySelector('.kt-video')?.currentTime > 0.3, null, { timeout: 15000 }).catch(() => undefined);
  };
  const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, name) }); };
  const LOOK = { fsClock: true, fsClockWindowed: true, fsClockStyle: 'glass', fsClockSize: 15, seekHeight: 8, seekDot: 18, seekDotShape: 'circle', seekDotHover: false, seekColor: '#4fc3f7', titleScale: 1.15, advisoryToast: true, bar: ['autoskip', 'speed', 'frames', 'cut', 'cliplast', 'aspect', 'shot', 'pip'] };

  for (const [kind, lang] of [['pc', 'en'], ['phone', 'en'], ['pc', 'ar']]) {
    const tag = `${kind} ${lang}`; const pc = kind === 'pc'; const ar = lang === 'ar'; const size = pc ? 'pc1258' : 'phone390';
    const { p, ctx } = await page(kind, lang, { prefs: LOOK }); await play(p); await sleep(1800);
    // the advisory, from the stand-in answer only
    const adv = await p.evaluate(() => { const c = document.querySelector('.kt-advisory'); return c ? { text: c.innerText.replace(/\s+/g, ' '), sev: [...c.querySelectorAll('li')].map((li) => li.dataset.sev), colours: [...c.querySelectorAll('*')].map((e) => getComputedStyle(e).color).concat([...c.querySelectorAll('.kt-adv-sev')].map((e) => getComputedStyle(e).backgroundColor)), asked: window.__asked.filter((u) => !/^http:\/\/127/.test(u)) } : null; });
    ok(`${tag}: the advisory card — the rating, three categories, the strongest first; only the stand-in asked`, !!adv && /TV-14/.test(adv.text) && adv.sev.join() === 'severe,moderate,mild' && adv.asked.some((u) => /graphql\.imdb\.com/.test(u)), adv);
    ok(`${tag}: the advisory's colours — no yellow, amber or orange`, !!adv && adv.colours.every((c) => !warm(c)), adv && adv.colours);
    // the clock, the title, the seek bar, the HDR chip
    const look = await p.evaluate(() => { const r = document.querySelector('.kt-player'); const c = document.querySelector('.kt-fsclock'); const k = document.querySelector('.kt-knob'); const pl = document.querySelector('.kt-played'); const tt = document.querySelector('.pcx-title') || document.querySelector('.kt-top .kt-title');
      return { clock: c && !c.hidden ? c.innerText.replace(/\s+/g, ' ') : null, style: c?.dataset.style, played: pl && getComputedStyle(pl).backgroundColor, ph: pl && getComputedStyle(pl).height, knob: k && getComputedStyle(k).width, knobOp: k && getComputedStyle(k).opacity, title: tt?.textContent, fs: tt && getComputedStyle(tt).fontSize, chips: [...document.querySelectorAll('.pcx-quality span')].map((x) => x.textContent), say: !!document.querySelector('.kt-flash') }; });
    ok(`${tag}: the full-screen clock with «${ar ? 'ينتهي الساعة' : 'Ends at'}» HH:MM (digits 0–9), glass`, !!look.clock && (ar ? /ينتهي الساعة/ : /Ends at/).test(look.clock) && /\d{1,2}:\d\d/.test(look.clock) && !/[٠-٩]/.test(look.clock) && look.style === 'glass', look);
    ok(`${tag}: the seek bar 8 px, its dot 18 px always shown, in its own colour (#4fc3f7)`, look.ph === '8px' && look.knob === '18px' && look.played === 'rgb(79, 195, 247)' && (!pc || look.knobOp === '1'), look);
    ok(`${tag}: the title 1.15× (${pc ? '19' : '15'} px → ${pc ? '21.85' : '17.25'} px)`, look.fs === (pc ? '21.85px' : '17.25px'), look);
    if (pc) { await sleep(1200); const chips = await p.evaluate(() => [...document.querySelectorAll('.pcx-quality span')].map((x) => x.textContent));
      ok(`${tag}: the quality chip and HDR10+ beside it (from the stream's name)`, chips.join() === 'SD,HDR10+', chips); }
    ok(`${tag}: the old flash is gone`, !look.say);
    if (pc) { await p.mouse.move(600, 400); await p.mouse.move(620, 420); await sleep(300); }
    await shot(p, `look-clock-advisory-${size}-${lang}.png`);
    // the bars hidden: the clock stays, in the corner
    await p.evaluate(() => document.querySelector('.kt-player').classList.add('hide-ui')); await sleep(450);
    const hid = await p.evaluate(() => { const c = document.querySelector('.kt-fsclock'); return { shown: !!c && !c.hidden && getComputedStyle(c).display !== 'none', top: c && Math.round(c.getBoundingClientRect().top), right: c && Math.round(innerWidth - c.getBoundingClientRect().right) }; });
    ok(`${tag}: the bars hidden — the clock stays, in the top right corner`, hid.shown && hid.top < 40 && hid.right <= 24, hid);
    await p.evaluate(() => document.querySelector('.kt-advisory')?.remove());
    await shot(p, `look-clock-barshidden-${size}-${lang}.png`);
    await p.evaluate(() => document.querySelector('.kt-player').classList.remove('hide-ui'));
    if (pc && !ar) {
      // Auto-skip: the panel by its button, the switches kept in Settings, the button lit
      await p.click('.kt-bottom [data-tool="autoskip"]'); await sleep(250);
      const pop = await p.evaluate(() => { const e = document.querySelector('.pcx-pop[data-pop="autoskip"]'); return e ? [...e.querySelectorAll('[data-sw]')].map((b) => `${b.dataset.sw}:${b.getAttribute('aria-checked')}`) : null; });
      ok(`${tag}: Auto-skip — All, intros, recaps, credits, previews, all off`, !!pop && pop.join() === '*:false,intro:false,recap:false,outro:false,preview:false', pop);
      await p.click('.pcx-pop [data-sw="intro"]'); await p.click('.pcx-pop [data-sw="outro"]'); await sleep(150);
      await shot(p, `look-autoskip-${size}-${lang}.png`);
      const kept = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).playerSkip?.auto);
      ok(`${tag}: intros and credits kept as skipped by themselves`, kept && kept.intro === true && kept.outro === true && !kept.recap, kept);
      await p.click('.pcx-pop [data-sw="*"]'); await sleep(100);
      const all = await p.evaluate(() => [...document.querySelectorAll('.pcx-pop [data-sw]')].every((b) => b.getAttribute('aria-checked') === 'true'));
      ok(`${tag}: All turns every one on`, all);
      await p.keyboard.press('Escape'); await sleep(150);
      ok(`${tag}: the button lit while any is on`, await p.evaluate(() => document.querySelector('.kt-bottom [data-tool="autoskip"]').classList.contains('on')));
      // the shapes' panel
      await p.click('.kt-bottom [data-tool="aspect"]'); await sleep(250);
      const shapes = await p.evaluate(() => [...document.querySelectorAll('.pcx-pop[data-pop="aspect"] [data-a]')].map((b) => b.dataset.a));
      // (One list for the panel, the phone's sheet, the picture menu and the key's cycle: picture.ts allAspects().)
      ok(`${tag}: the shapes' panel — Fit, Fill, Stretch, 4:3 … 32:9, 1.85:1, 2.35:1, 2.39:1`, shapes.join() === 'fit,fill,stretch,4:3,16:9,16:10,21:9,32:9,1.85:1,2.35:1,2.39:1', shapes);
      { const hs = await p.evaluate(() => [...document.querySelectorAll('.pcx-pop[data-pop="aspect"] [data-a]')].map((b) => Math.round(b.getBoundingClientRect().height)));
        ok(`${tag}: the shapes' rows their full 40 px (not shrunk to their text)`, hs.every((x) => x >= 40), hs); }
      await p.click('.pcx-pop [data-a="2.39:1"]'); await p.click('.pcx-pop .pcx-zoom-b[aria-label="Zoom in a little (crop the bars)"]'); await sleep(250);
      const sh = await p.evaluate(() => ({ sel: document.querySelector('.pcx-pop [aria-checked="true"]')?.dataset.a, z: document.querySelector('.pcx-zoom-v')?.textContent, vw: document.querySelector('.kt-video').getBoundingClientRect().width, vh: document.querySelector('.kt-video').getBoundingClientRect().height, chip: document.querySelector('.kt-bottom [data-tool="aspect"]')?.textContent }));
      ok(`${tag}: 2.39:1 chosen — the picture that shape, the chip says it; the fine zoom 101.7 %`, sh.sel === '2.39:1' && Math.abs(sh.vw / sh.vh - 2.39) < 0.03 && sh.chip === '2.39:1' && sh.z === '101.7%', sh);
      await shot(p, `look-aspect-${size}-${lang}.png`);
      await p.keyboard.press('Escape'); await sleep(150);
      // Alt+↑: the fine zoom said in the pill at the top
      await p.keyboard.press('Alt+ArrowUp'); await sleep(150);
      { const z = await p.evaluate(() => ({ say: document.querySelector('.kt-hpill.kt-say')?.textContent ?? null, pills: [...document.querySelectorAll('.kt-hpill')].map((x) => x.className + ':' + x.textContent), active: document.activeElement?.className }));
        ok(`${tag}: Alt+↑ — the fine zoom said in the pill (103.5 %)`, z.say === '103.5%', z); }
      // a last-seconds clip with a subtitle on: asked with or without it
      await p.evaluate((u) => { const v = document.querySelector('.kt-video'); v.currentTime = 40; }, `${BASE}/media/line.vtt`); await sleep(400);
      await p.click('.kt-bottom [data-tool="cliplast"]'); await sleep(400);
      const cl = await p.evaluate(() => ({ pop: document.querySelector('.pcx-pop[data-pop="cliplast"]')?.innerText ?? null, sheet: document.querySelector('.sheet .sheet-head h3')?.textContent ?? null }));
      ok(`${tag}: no subtitle on — the clip of the last 30 s made at once (the clip sheet, no question)`, !cl.pop && !!cl.sheet, cl);
      await p.keyboard.press('Escape'); await sleep(300);
    }
    if (!pc) {
      // a phone: the Auto-skip menu's rows 48 px, switches
      await p.evaluate(() => document.querySelector('[data-tool="autoskip"]')?.click()); await sleep(400);
      const rows = await p.evaluate(() => [...document.querySelectorAll('.sheet[data-menu="autoskip"] .switch-row')].map((r) => ({ h: Math.round(r.getBoundingClientRect().height), sw: r.querySelector('input')?.getAttribute('role') })));
      ok(`${tag}: Auto-skip menu — five rows, switches, each at least 48 px`, rows.length === 5 && rows.every((r) => r.h >= 48 && r.sw === 'switch'), rows);
      await shot(p, `look-autoskip-${size}-${lang}.png`);
      await p.keyboard.press('Escape'); await sleep(200);
    }
    // «Not for this title»
    await ctx.close();
    if (!ar) { const { p: p2, ctx: c2 } = await page(kind, lang, { prefs: LOOK }); await play(p2); await sleep(1500);
      await p2.click('.kt-advisory .kt-adv-ignore'); await sleep(400);
      const ig = await p2.evaluate(() => ({ gone: !document.querySelector('.kt-advisory'), kept: JSON.parse(localStorage.getItem('kt.advisory.ignored') || '[]') }));
      ok(`${tag}: «Not for this title» — gone, kept`, ig.gone && ig.kept.includes('tt0000777'), ig);
      await c2.close(); }
  }
  { // Off (the default): nothing asked, no card, no clock (only the title database's own host counts: the skip-time
    // services, on by default, are asked by IMDb id — imdb_id= in their address — and are not the advisory)
    const { p, ctx } = await page('pc', 'en', {}); await play(p); await sleep(1500);
    const r = await p.evaluate(() => ({ card: !!document.querySelector('.kt-advisory'), asked: window.__asked.filter((u) => /^https?:\/\/[^/?#]*imdb\.com\//.test(u)).length, clock: !!document.querySelector('.kt-fsclock:not([hidden])'), seekh: document.querySelector('.kt-player').dataset.seekh ?? null, title: document.querySelector('.pcx-title')?.textContent, sub: document.querySelector('.pcx-title2')?.textContent }));
    ok('defaults: no advisory asked or shown, no full-screen clock, the seek bar its style\'s own, the show first', !r.card && r.asked === 0 && !r.clock && r.seekh === null && r.title === 'Lantern Bay' && /1/.test(r.sub || ''), r);
    await ctx.close();
  }
  { // The episode first; a picture of your own on the play button; RTX not offered off Windows
    const pic = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="#80deea"><circle cx="12" cy="12" r="10"/></svg>');
    const { p, ctx } = await page('pc', 'en', { prefs: { titleSeriesFirst: false }, icons: { 'play-pause:playing': pic, 'play-pause:paused': pic } }); await play(p); await sleep(800);
    const r = await p.evaluate(() => ({ title: document.querySelector('.pcx-title')?.textContent, sub: document.querySelector('.pcx-title2')?.textContent, img: document.querySelector('.pcx-play .kt-cicon')?.getAttribute('src')?.slice(0, 18) ?? null, rtx: !!document.querySelector('[data-tool="rtx"]') }));
    ok('the episode first: «Season 1 · Episode 3», the show under it', /1/.test(r.title || '') && /3/.test(r.title || '') && r.sub === 'Lantern Bay', r);
    ok('your own picture on the play button', r.img === 'data:image/svg+xml', r);
    ok('RTX and HDR not offered off Windows', !r.rtx);
    await ctx.close();
  }
  { // Settings → Player: the clock's rows, the seek bar's rows, «Button pictures»
    const { p, ctx } = await page('pc', 'en', {}); await p.goto(`${BASE}/#/settings/player/appearance`); await sleep(1500);
    const rows = await p.evaluate(() => ({ clock: !!document.querySelector('[data-pref="fsClock"]'), title: !!document.querySelector('.kt-vs-titleScale'), adv: !!document.querySelector('[data-pref="advisoryToast"]') }));
    ok('Settings → Player → Appearance: the full-screen clock, the title\'s size, the advisory switch', rows.clock && rows.title && rows.adv, rows);
    await shot(p, 'look-settings-appearance-pc1258-en.png');
    await p.goto(`${BASE}/#/settings/player/seekbar`); await sleep(1200);
    const sb = await p.evaluate(() => ({ h: !!document.querySelector('.kt-vs-seekHeight'), d: !!document.querySelector('.kt-vs-seekDot'), col: !!document.querySelector('[data-pref="seekColor"] input[type="color"]') }));
    ok('Settings → Player → Seek bar: height, dot, colour', sb.h && sb.d && sb.col, sb);
    await shot(p, 'look-settings-seekbar-pc1258-en.png');
    await p.goto(`${BASE}/#/settings/player/layout`); await sleep(1200);
    await p.evaluate(() => { const d = document.querySelector('.kt-icon-box'); if (d) { d.open = true; d.scrollIntoView(); } }); await sleep(200);
    const ic = await p.evaluate(() => [...document.querySelectorAll('.kt-icon-row')].map((r) => r.dataset.iconSlot));
    ok('Settings → Player → Layout: «Button pictures» — play, pause, the seek steps, the episodes, back, full screen and the tools', ic.slice(0, 8).join() === 'play-pause:paused,play-pause:playing,seek-back,seek-forward,prev,next,back,fullscreen' && ic.includes('autoskip') && ic.length > 30, ic.slice(0, 10));
    await shot(p, 'look-settings-icons-pc1258-en.png');
    await ctx.close();
  }
  ok('no page errors', errors.length === 0, errors.slice(0, 5));
  await br.close(); web.close(); fs.rmSync(MEDIA, { recursive: true, force: true }); end();
})().catch((e) => { console.error(e); process.exit(1); });
