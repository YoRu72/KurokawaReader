// node tests/fontnetlive.cjs [--shots <dir>] — subtitle fonts on a computer's styled renderer (src/player/subs.ts,
// fontSources.ts, subFallback.ts, fontNet/), in the built app with the desktop bridge stubbed; the «system font» and
// the online source are this test's own (the fixture Caladea Bold), nothing leaves the test:
//  A. «Never use system fonts for subtitles» on (the default): a line whose style names a font only the system has is
//     drawn exactly as a line naming the app's own fallback — Arabic text in Uthman, Latin text in Inter; turned off:
//     the system font is used for Latin (it has those letters) but still not for Arabic (it has none of them).
//  B. a font found nowhere is fetched from the online source while the video plays on, and the renderer draws the
//     line in it without the video being opened again (Inter before, the fetched face after).
const path = require('node:path'); const fs = require('node:fs'); const http = require('node:http');
const DIST = path.join(__dirname, '..', 'dist'); const CLIP = path.join(__dirname, 'fixtures', 'clip-320x180.webm'); const FONT = path.join(__dirname, 'fixtures', 'Caladea-Bold.ttf');
const argv = process.argv.slice(2); const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 400)); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 420000).unref();

const assOf = (font, text) => ['[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 640', 'PlayResY: 360', '', '[V4+ Styles]',
  'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
  `Style: Main,${font},44,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,30,1`, '', '[Events]',
  'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  `Dialogue: 0,0:00:00.00,0:00:29.00,Main,,0,0,0,,${text}`].join('\n');
const AR = 'هذا النصل يملك ماضياً مظلماً'; const EN = 'This blade has a dark past';

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('skip (no playwright)'); process.exit(0); }
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.webm': 'video/webm', '.wasm': 'application/wasm' };
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p === '/') p = '/index.html';
    const f = p === '/media/clip.webm' ? CLIP : path.join(DIST, p);
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const size = fs.statSync(f).size; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); const type = MIME[path.extname(f)] || 'application/octet-stream';
    if (range) { const a = Number(range[1]), b = range[2] ? Number(range[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
    res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
  }).listen(0);
  const BASE = `http://127.0.0.1:${web.address().port}`;
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const font64 = fs.readFileSync(FONT).toString('base64');

  /** The player opened on the clip with this styled subtitle; the canvas's pixels hashed once drawn. */
  async function run(o) {
    const ctx = await br.newContext({ viewport: { width: 1280, height: 720 }, colorScheme: 'dark' });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript(([ass, sysFont, online, noSys, font64]) => {
      const text = { '/videos/Clip.signs.ass': ass }; const bin = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer;
      window.__http = [];
      const httpStub = async (q) => {
        const pth = decodeURIComponent(new URL(q.url).pathname); window.__http.push(pth);
        if (pth === '/search/Caladea') return { status: 200, url: q.url, headers: {}, body: '<html><body><a href="/caladea-font-download.html">Caladea</a></body></html>' };
        if (pth === '/caladea-font-download.html') return { status: 200, url: q.url, headers: {}, body: '<html><body><p>100% Free</p><a href="/wp-content/fonts/x/caladea.ttf">Download</a></body></html>' };
        if (pth === '/wp-content/fonts/x/caladea.ttf') return { status: 200, url: q.url, headers: { 'content-type': 'font/ttf' }, body: font64 };
        return { status: 404, url: q.url, headers: {}, body: '' };
      };
      localStorage.setItem('kt.pc.starter', '1');
      window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: () => () => {}, ffprobe: async () => ({ streams: [] }), ffmpegAvailable: async () => ({ ok: false }), http: httpStub,
        fontDirs: async () => (sysFont ? ['/sys/fonts'] : []), fontIndex: async () => (sysFont ? [{ path: '/sys/fonts/Caladea-Bold.ttf', families: ['Caladea', 'Caladea Bold'], size: 1 }] : []),
        siblings: async () => Object.keys(text), readFile: async (f) => { if (text[f] !== undefined) return new TextEncoder().encode(text[f]).buffer; if (f === '/sys/fonts/Caladea-Bold.ttf') return bin(font64); throw new Error('none'); } },
      { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => undefined) });
      if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player.hint', '1');
        localStorage.setItem('kt.player', JSON.stringify({ autoSubs: false, resume: 'never', controlsTimeout: 30, subNoSystemFonts: noSys, sysFontsOnce: true }));
        localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', playerPauseOverlay: false, subLangs: ['en'], onlineFonts: { enabled: online } })); }
    }, [assOf(o.font, o.text), !!o.sysFont, !!o.online, o.noSys !== false, font64]);
    await p.goto(`${BASE}/#/`); await p.waitForTimeout(800);
    for (let i = 0; i < 5; i++) { await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Clip', path: '/videos/Clip.webm' } })), `${BASE}/media/clip.webm`); if (await p.waitForSelector('.kt-player', { timeout: 3000 }).then(() => true, () => false)) break; }
    await p.waitForFunction(() => document.querySelector('.kt-video')?.readyState >= 2, null, { timeout: 15000 }).catch(() => undefined);
    await p.evaluate(async () => { const v = document.querySelector('.kt-video'); v.pause(); v.currentTime = 5; await new Promise((r) => v.addEventListener('seeked', r, { once: true })); });
    const drawn = () => p.waitForFunction(() => { const cv = document.querySelector('.kt-ass'); if (!cv || cv.hidden || !cv.width) return false; const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; for (let i = 3; i < d.length; i += 4) if (d[i] > 40) return true; return false; }, null, { timeout: 6000 }).then(() => true, () => false);
    for (let i = 0; i < 4 && !(await drawn()); i++) { await p.evaluate(() => document.querySelector('.kt-player')?.focus()); await p.keyboard.press('v'); }
    const hash = () => p.evaluate(() => { const cv = document.querySelector('.kt-ass'); if (!cv || cv.hidden || !cv.width) return null; const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let h = 2166136261, ink = 0; for (let i = 0; i < d.length; i++) { h = Math.imul(h ^ d[i], 16777619); } for (let i = 3; i < d.length; i += 4) if (d[i] > 40) ink++; return `${cv.width}x${cv.height}:${ink}:${(h >>> 0).toString(16)}`; });
    // (Settled: the same picture twice, half a second apart.)
    const settled = async () => { let a = await hash(), b = null; for (let i = 0; i < 12; i++) { await sleep(500); b = await hash(); if (a && a === b) break; a = b; } return b; };
    return { p, ctx, errors, settled };
  }
  const pic = async (o, shot) => { const r = await run(o); const h = await r.settled(); if (SHOTS && shot) await r.p.screenshot({ path: path.join(SHOTS, shot) }); ok(`${o.font} / ${o.text.slice(0, 12)}…: no page errors`, !r.errors.length, r.errors); await r.ctx.close(); return h; };

  // ---- A. the rule
  const uth = await pic({ font: 'KFGQPC Uthman Taha Naskh', text: AR }); const inter = await pic({ font: 'Inter', text: EN });
  ok('the reference lines are drawn', !!uth && !!inter, { uth, inter });
  const arOn = await pic({ font: 'Caladea', text: AR, sysFont: true }, 'live-ar-system-on.png');
  ok('rule on: an Arabic line in a system-only font is drawn exactly as in the app\'s Uthman', arOn === uth, { arOn, uth });
  const enOn = await pic({ font: 'Caladea', text: EN, sysFont: true }, 'live-en-system-on.png');
  ok('rule on: a Latin line in a system-only font is drawn exactly as in the app\'s Inter', enOn === inter, { enOn, inter });
  const enOff = await pic({ font: 'Caladea', text: EN, sysFont: true, noSys: false }, 'live-en-system-off.png');
  ok('rule off: the system font with the line\'s letters is used (a different picture)', !!enOff && enOff !== inter, { enOff, inter });
  const arOff = await pic({ font: 'Caladea', text: AR, sysFont: true, noSys: false });
  ok('rule off: a system font without Arabic letters is still not used for Arabic (Uthman)', arOff === uth, { arOff, uth });

  // ---- B. fetched while playing, drawn without reopening
  const r = await run({ font: 'Caladea', text: EN, online: true });
  const first = await r.settled();
  await r.p.waitForFunction(() => window.__http.includes('/wp-content/fonts/x/caladea.ttf'), null, { timeout: 30000 }).catch(() => undefined);
  let after = first; for (let i = 0; i < 40 && (after === first || after === inter); i++) { await sleep(500); after = await r.settled(); }
  const opened = await r.p.evaluate(() => document.querySelectorAll('.kt-player').length);
  ok('online: the source was asked and its file fetched', (await r.p.evaluate(() => window.__http)).includes('/wp-content/fonts/x/caladea.ttf'), await r.p.evaluate(() => window.__http));
  ok('online: before the fetch the line is in Inter (the fallback)', first === inter, { first, inter });
  ok('online: after the fetch the same player draws it in the fetched face (no reopening)', opened === 1 && after === enOff, { after, enOff, opened });
  if (SHOTS) await r.p.screenshot({ path: path.join(SHOTS, 'live-en-fetched.png') });
  ok('online: no page errors', !r.errors.length, r.errors); await r.ctx.close();

  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
