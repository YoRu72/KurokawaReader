// Shorts that play in the feed. In node: the rules (src/views/shortsRules.ts) — which clip is the current one, when a clip
// fills the feed, when one is left to the full player, what follows its end, the wheel, the held speed, the order kept.
// In one browser, on a phone and on a computer (the shells faked, clips made here with ffmpeg, one file that is no video):
//   · one video for the whole feed; the still until the first frame; muted with an Unmute button where sound is refused;
//   · a tap pauses and goes on, a hold on a side is twice as fast until it is let go, the bar dragged;
//   · a sheet, the background, the full player and another place let the file go, and it goes on at the same second;
//   · the next clip by itself, or the same again; a file that cannot be played keeps its Play, which opens the player;
//   · no place written into the history; the setting off: a tap opens the player, as before.
// KT_SHOTS=<dir>: pictures (phone en and ar, computer). KT_CLIPS=<dir>: the clips made once and kept there. Without ffmpeg only the rules are tested.
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const http = require('node:http'); const { execFileSync } = require('node:child_process'); const esb = require('esbuild');
const ROOT = path.join(__dirname, '..'); const DIST = path.join(ROOT, 'dist'); const SHOTS = process.env.KT_SHOTS || '';
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 400)); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 480_000).unref();

const bundle = (f) => { const out = esb.buildSync({ entryPoints: [path.join(ROOT, 'src/views', f)], bundle: true, format: 'cjs', write: false, platform: 'node', logLevel: 'silent' }); const m = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require); return m.exports; };
const R = bundle('shortsRules.ts');
function rules() {
  ok('current: the clip that fills most of the feed', R.currentClip([0, 1, 0], -1) === 1 && R.currentClip([0.3, 0.7, 0], 0) === 1);
  ok('current: half and half, or none in sight, stays with the one that was', R.currentClip([0.5, 0.5], 0) === 0 && R.currentClip([0.5, 0.5], 1) === 1 && R.currentClip([0.4, 0.45], 0) === 0 && R.currentClip([0, 0, 0], 2) === 2 && R.currentClip([], 3) === -1 && R.currentClip([0.2, 0.2], -1) === -1);
  ok('fill: an upright clip that loses at most 15 % of its width', R.fillsFeed(3 / 4, 0.69) && R.fillsFeed(0.5625, 0.5625 * 0.85) && !R.fillsFeed(0.5625, 0.5625 * 0.84));
  ok('fill: never a level or square clip, a level feed, or a clip narrower than the feed', !R.fillsFeed(16 / 9, 0.69) && !R.fillsFeed(1, 0.9) && !R.fillsFeed(3 / 4, 1.6) && !R.fillsFeed(0.5625, 0.69) && !R.fillsFeed(0, 0.69) && !R.fillsFeed(0.7, NaN));
  const st = (o) => R.startOf({ error: false, frame: false, known: false, width: 0, ms: 0, ...o });
  ok('fall-back: an error, sound without a picture, or nothing after 2.5 s', st({ error: true }) === 'cannot' && st({ known: true }) === 'cannot' && st({ ms: 2500 }) === 'cannot' && st({ ms: 2499 }) === 'wait' && st({ known: true, width: 540, ms: 900 }) === 'wait' && st({ known: true, width: 540, ms: 2600 }) === 'cannot');
  ok('fall-back: once a frame was seen it plays, however long', st({ frame: true, ms: 9000 }) === 'plays');
  ok('end: the next when it plays on and there is one, else the same again', R.atEnd(true, 0, 3) === 'next' && R.atEnd(true, 2, 3) === 'again' && R.atEnd(false, 0, 3) === 'again' && R.atEnd(true, -1, 3) === 'again');
  ok('hold: the outer 35 % of each side', R.onSide(10, 400) && R.onSide(390, 400) && !R.onSide(200, 400) && !R.onSide(141, 400) && !R.onSide(0, 0));
  ok('hold: the speed set in the player, 2× without one', R.heldRate(3) === 3 && R.heldRate(1) === 2 && R.heldRate(undefined) === 2 && R.heldRate('x') === 2 && R.heldRate(40) === 4 && R.heldRate(0.5) === 0.5);
  const w = R.wheel(); const run = (l) => l.map(([dy, at]) => R.wheelStep(w, dy, at)).join();
  ok('wheel: each notch of a mouse one clip, both ways', run([[100, 0], [100, 200], [-100, 400]]) === '1,1,-1');
  ok('wheel: a touch pad’s run counts once, again only when kept up', run(Array.from({ length: 60 }, (_, i) => [12, 5000 + i * 16])).split(',').filter((x) => x === '1').length === 2 && run(Array.from({ length: 30 }, (_, i) => [12, 9000 + i * 16])).split(',').filter((x) => x === '1').length === 1);
  const v = (...p) => p.map((x) => ({ path: x }));
  ok('order: clips seen stay where they are, gone ones left out, new ones after them', R.keepOrder(['c', 'a', 'b'], v('a', 'n', 'c', 'm')).map((x) => x.path).join('') === 'canm');
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.webm': 'video/webm' };
const CLIPS = [ // name, width, height, seconds, colours, a frame's words
  ['Lanterns on the river.webm', 540, 780, 6, ['0x1b1f5e', '0xc2477a', '0xf2a7b8']],
  ['A quiet morning at the harbour.webm', 640, 360, 6, ['0x0b3a53', '0x2f8f9d', '0xd6f0f0']],
  ['Rain on the window.webm', 360, 640, 6, ['0x10261f', '0x2f7d5b', '0xa9e5c5']],
  ['Old camera clip.mkv', 1080, 1440, 5, null],
];
function make(dir) {
  for (const [name, w, hh, s, c] of CLIPS) {
    const f = path.join(dir, name); if (!c) { fs.writeFileSync(f, Buffer.alloc(40_000, 'this is no video ')); execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'gradients=s=270x360:c0=0x3a2340:c1=0x8a5a9b:n=2', '-frames:v', '1', `${f}.jpg`]); continue; }
    // (Drawn small and enlarged: a busy machine takes minutes for the full size.)
    const src = `gradients=s=${w / 10}x${hh / 10}:r=12:n=3:c0=${c[0]}:c1=${c[1]}:c2=${c[2]}:speed=0.05:type=radial,scale=${w}:${hh}:flags=bicubic,format=yuv420p`;
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', src, '-f', 'lavfi', '-i', 'sine=frequency=220', '-t', String(s), '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '500k', '-g', '6', '-c:a', 'libopus', '-b:a', '16k', f]);
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', f, '-frames:v', '1', `${f}.jpg`]);
  }
}
/** The made-up shell, a phone's or a computer's. */
function shell({ lang, pc, clips, seed, refuse }) {
  // (A web view that plays no sound before a touch: headless Chromium never refuses by itself, and counts the test's own look into the page as a touch.)
  if (refuse) { let touched = false; addEventListener('pointerdown', () => { touched = true; }, true); const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { return !this.muted && !touched ? Promise.reject(new DOMException('no sound yet', 'NotAllowedError')) : play.call(this); }; }
  const root = pc ? 'D:\\Clips' : '/sdcard/DCIM/Clips'; const sep = pc ? '\\' : '/'; const now = Date.now();
  if (!localStorage.getItem('kr.lang')) {
    localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app' }));
    localStorage.setItem('kt.videos.lib', JSON.stringify(pc ? { roots: [root] } : {})); localStorage.setItem('kt.videos.shorts', JSON.stringify({ loved: [], blocked: [], seed }));
  }
  const url = (p) => `${location.origin}/clip/${encodeURIComponent(p.split(sep).pop())}`; const wrap = (api) => new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
  const facts = clips.map(([name, w, hh, s], i) => ({ id: i + 1, path: root + sep + name, name, folder: 'Clips', dir: root, duration: s * 1000, size: 3e6 + i, width: w, height: hh, mtime: now - i * 1e6 }));
  if (pc) { window.kurokawaTools = wrap({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: () => () => {}, listDir: async (p) => ({ entries: p === root ? facts.map((f) => ({ name: f.name, path: f.path, dir: false, size: f.size, mtime: f.mtime })) : [] }), fileUrl: async (p) => url(p),
    ffprobe: async (p) => { const f = facts.find((x) => x.path === p); return JSON.stringify({ format: { duration: String(f.duration / 1000) }, streams: [{ index: 0, codec_type: 'video', codec_name: 'vp8', width: f.width, height: f.height, avg_frame_rate: '24/1' }] }); } }); return; }
  // (The full player there is mpv: a made-up one that only notes what it was asked to open, and where.)
  const ls = {}; const emit = (d) => (ls.mpv || []).forEach((f) => f(d)); window.__opens = [];
  const mpv = { mpvAvailable: async () => ({ available: true, bundled: true }), mpvSet: async () => ({}), mpvCommand: async () => ({}), mpvClose: async () => ({}), mpvTimeRate: async () => ({}), mpvGet: async ({ name }) => ({ value: name === 'duration' ? '6' : name === 'track-list' ? '[]' : null }),
    mpvOpen: async (o) => { window.__opens.push({ url: o.url, start: Number(o.options.start ?? 0) }); setTimeout(() => { emit({ event: 'loaded' }); emit({ prop: 'duration', value: 6 }); emit({ prop: 'time-pos', value: Number(o.options.start ?? 0) }); emit({ prop: 'track-list', value: '[]' }); }, 30); } };
  const api = { ...mpv, addListener: (ev, fn) => { (ls[ev] ||= []).push(fn); return { remove() { ls[ev] = ls[ev].filter((x) => x !== fn); } }; }, list: async () => ({ tasks: [] }), mediaAccess: async () => ({ granted: true }), mediaVideos: async () => ({ videos: facts }), videoThumb: async (o) => ({ url: `${url(o.path)}.jpg` }), localUrl: async (o) => ({ url: url(o.path) }), filesList: async () => ({ entries: [] }), filesRoots: async () => ({ roots: [{ path: '/sdcard' }] }), filesStat: async () => ({ exists: true }) };
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: wrap(api) }, PluginHeaders: [] };
}

(async () => {
  rules();
  let ff = true; try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); } catch { ff = false; }
  if (!ff) { console.log('ffmpeg not available: the feed itself was not tested'); process.exit(fails ? 1 : 0); }
  const L = bundle('vlib.ts'); const kept = process.env.KT_CLIPS; const media = kept || fs.mkdtempSync(path.join(os.tmpdir(), 'kt-shorts-'));
  if (!kept) process.on('exit', () => fs.rmSync(media, { recursive: true, force: true })); if (!fs.existsSync(path.join(media, CLIPS.at(-1)[0]))) { fs.mkdirSync(media, { recursive: true }); make(media); }
  // (A seed that keeps the clips in the order above.)
  const ids = CLIPS.map((_, i) => i); let seed = 1; while (L.shuffled(ids, seed).join() !== ids.join()) seed++;
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = p.startsWith('/clip/') ? path.join(media, path.basename(p)) : path.join(DIST, p);
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } const size = fs.statSync(f).size; const type = MIME[path.extname(f)] || 'application/octet-stream';
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); if (!m) { res.writeHead(200, { 'content-type': type, 'content-length': size, 'accept-ranges': 'bytes' }); fs.createReadStream(f).pipe(res); return; }
    const a = +m[1], b = m[2] ? +m[2] : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'content-length': b - a + 1, 'accept-ranges': 'bytes' }); fs.createReadStream(f, { start: a, end: b }).pipe(res);
  }).listen(0); await new Promise((r) => web.once('listening', r));
  const { chromium } = require('playwright'); const br = await chromium.launch(); const errors = [];
  const open = async (pc, lang, refuse = false) => {
    const ctx = await br.newContext(pc ? { viewport: { width: 1440, height: 900 } } : { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }); await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); await p.addInitScript(shell, { lang, pc, clips: CLIPS, seed, refuse });
    await p.goto(`http://127.0.0.1:${web.address().port}/#/videos?tab=shorts`); await p.waitForSelector('.vl-short', { timeout: 20000 });
    const X = {
      p, ctx,
      /** What the feed does now. */
      now: () => p.evaluate(() => { const v = document.querySelector('.vl-shorts video'); const c = v?.closest('.vl-short') ?? null; return { videos: document.querySelectorAll('.vl-shorts video').length, name: c?.dataset.path.split(/[\\/]/).pop() ?? null, src: !!v?.getAttribute('src'), paused: v?.paused, t: v?.currentTime ?? 0, d: v?.duration, rate: v?.playbackRate, muted: v?.muted, fit: v && getComputedStyle(v).objectFit, cls: c?.className ?? '', still: c && getComputedStyle(c.querySelector('.vl-short-pic')).opacity, label: c?.querySelector('.vl-short-play').getAttribute('aria-label') }; }),
      until: async (f, ms = 9000) => { const end = Date.now() + ms; let s; do { s = await X.now(); if (f(s)) return s; await p.waitForTimeout(80); } while (Date.now() < end); return s; },
      plays: (i) => X.until((s) => s.name === CLIPS[i][0] && /showing/.test(s.cls) && !s.paused),
      feed: () => p.$eval('.vl-shorts', (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }),
      /** How far the clip in sight lies from the feed's top, in px. */
      off: () => p.$eval('.vl-shorts', (e) => Math.min(...[...e.children].map((c) => Math.abs(c.getBoundingClientRect().top - e.getBoundingClientRect().top)))),
      go: (i) => p.$eval('.vl-shorts', (e, k) => { e.scrollTop = e.clientHeight * k; }, i),
      /** The clip kept from its end while a slow machine takes its pictures (one video for the whole feed, so once is enough). */
      loop: (on) => p.$eval('.vl-shorts video', (v, x) => { v.loop = x; }, on),
      seek: (s) => p.$eval('.vl-shorts video', (v, t) => { v.currentTime = t; }, s),
      shot: async (n) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, `shorts-${n}-${pc ? 'pc' : 'phone'}-${lang}.png`) }); },
    }; return X;
  };

  /* ---- a phone ---- */
  let X = await open(false, 'en'); let { p } = X; let s = await X.plays(0); await X.loop(true); const memory = () => p.evaluate(() => localStorage.getItem('kt.player.memory'));
  ok('the clip in sight plays by itself, one video for the whole feed, its still gone after the first frame', s.videos === 1 && s.name === CLIPS[0][0] && !s.paused && Number(s.still) < 1, s);
  ok('an upright clip that loses little fills the feed', s.fit === 'cover', s); ok('its button says Pause', /^Pause /.test(s.label), s.label);
  ok('sound on, still playing', !s.muted && !s.paused && !(await p.isVisible('.vl-live-sound')), s);
  await X.seek(2.4); await p.waitForTimeout(700); await X.shot('upright');
  const b = await X.feed(); const mid = [b.x + b.w / 2, b.y + b.h * 0.4];
  await p.touchscreen.tap(...mid); await p.waitForTimeout(150); s = await X.now(); ok('a tap pauses, Play in the middle', s.paused && s.src && /halt/.test(s.cls) && /^Play /.test(s.label), s); await p.waitForTimeout(250); await X.shot('paused');
  await p.touchscreen.tap(...mid); s = await X.until((q) => !q.paused); ok('a tap goes on', !s.paused && !/halt/.test(s.cls), s);
  await X.seek(0.5); await p.mouse.move(b.x + b.w - 30, mid[1]); await p.mouse.down(); await p.waitForTimeout(750); s = await X.now(); const pill = await p.textContent('.vl-live-pill'); await p.mouse.up(); await p.waitForTimeout(150); let q = await X.now();
  ok('a hold on the side: 2× while held, 1× after it, and no pause', s.rate === 2 && pill === '2×' && q.rate === 1 && !q.paused, { s, q, pill });
  await p.mouse.move(mid[0], mid[1]); await p.mouse.down(); await p.waitForTimeout(650); s = await X.now(); await p.mouse.up(); ok('a hold in the middle does nothing', s.rate === 1, s); await p.waitForTimeout(100); if ((await X.now()).paused) await p.touchscreen.tap(...mid); await X.plays(0);
  const r = await p.$eval('.vl-live-bar', (e) => { const x = e.getBoundingClientRect(), y = e.firstElementChild.getBoundingClientRect(); return { h: x.height, y: x.y + x.height / 2, x: y.x, w: y.width }; });
  await p.mouse.move(r.x + 5, r.y); await p.mouse.down(); await p.mouse.move(r.x + r.w * 0.3, r.y, { steps: 4 }); await p.mouse.move(r.x + r.w * 0.5, r.y - 6, { steps: 4 }); await p.waitForTimeout(150); s = await X.now(); await X.shot('drag'); await p.mouse.up(); q = await X.until((z) => !z.paused);
  ok('the bar dragged: half way, 48 px to touch, playing on after', r.h >= 48 && Math.abs(s.t - 3) < 0.4 && !q.paused && q.t >= 2.8, { r, t: s.t, q });
  // what covers it
  const t0 = (await X.now()).t; await p.click('.vl-shorts-head [data-icon="settings"]'); await p.waitForSelector('.vl-opts'); await p.waitForTimeout(500); s = await X.now(); ok('a sheet over it: paused, the file let go, the last frame in sight', s.paused && !s.src && /frozen/.test(s.cls), s); await X.shot('settings');
  ok('the switch «Play in the feed» is on', await p.locator('.vl-opts .switch-row', { hasText: 'Play in the feed' }).locator('input').isChecked());
  await p.keyboard.press('Escape'); s = await X.plays(0); ok('the sheet closed: on from the same second, the same clip', s.name === CLIPS[0][0] && s.t >= t0 - 0.2 && s.t < 5.9 && !/frozen/.test(s.cls), { t0, s });
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); }); await p.waitForTimeout(150); s = await X.now(); ok('the app in the background: paused, the file let go', s.paused && !s.src, s);
  await p.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); }); s = await X.plays(0); ok('back in front: it plays on', !s.paused && s.src, s);
  // the next clips
  await X.go(1); s = await X.plays(1); ok('swiped: the next clip plays in the same video, shown whole', s.videos === 1 && s.name === CLIPS[1][0] && s.fit === 'contain' && s.t < 2, s); await p.waitForTimeout(500); await X.shot('level');
  await X.loop(false); await X.seek(5.6); s = await X.plays(2); ok('at its end the next one plays by itself', s.name === CLIPS[2][0], s);
  await p.evaluate(() => { location.hash = '#/settings'; }); await p.waitForTimeout(500); await p.evaluate(() => { location.hash = '#/videos?tab=shorts'; }); s = await X.plays(2); ok('another place and back: the same clip, playing', s.name === CLIPS[2][0] && s.videos === 1, s);
  ok('no place written into the history', (await memory()) === null || !Object.keys(JSON.parse(await memory())).length, await memory());
  await X.go(3); await p.waitForSelector('.vl-short.cant', { timeout: 8000 }); await p.waitForTimeout(300); const bad = await p.$eval('.vl-short.cant', (e) => ({ name: e.dataset.path, video: !!e.querySelector('video'), icon: getComputedStyle(e.querySelector('.vl-short-icon')).opacity, still: getComputedStyle(e.querySelector('.vl-short-pic')).opacity }));
  ok('a file the page cannot play stays a picture with Play', /Old camera/.test(bad.name) && !bad.video && bad.icon === '1' && bad.still === '1', bad); await X.shot('cannot');
  await p.touchscreen.tap(...mid); ok('its Play opens the full player', !!(await p.waitForSelector('.player-view', { timeout: 8000 }).catch(() => null))); const shut = async () => { for (let i = 0; i < 4 && (await p.$('.player-view')); i++) { await p.evaluate(() => document.querySelector('.player-view')?.dispatchEvent(new CustomEvent('kt-close'))); await p.waitForTimeout(300); } await p.keyboard.press('Escape'); }; await shut();
  await X.go(0); await X.plays(0); await X.seek(3); await p.waitForTimeout(200); const n0 = await p.evaluate(() => window.__opens.length); await p.click('.vl-live-ui .icon-btn'); await p.waitForFunction((n) => window.__opens.length > n, n0, { timeout: 8000 }).catch(() => undefined); await p.waitForTimeout(300);
  const full = await p.evaluate(() => window.__opens.at(-1) ?? null); s = await X.now(); ok('«Open in player»: the full player on this clip at the same second, the feed silent', !!full && full.url.endsWith(CLIPS[0][0]) && full.start >= 2.8 && full.start < 6 && s.paused && !s.src, { full, s });
  await shut(); await p.waitForTimeout(300); s = await X.now(); ok('back from the player: the clip waits for a tap', s.paused && !s.src && /halt/.test(s.cls), s);
  await p.touchscreen.tap(...mid); s = await X.plays(0); ok('a tap goes on in the feed', !s.paused, s);
  // not on to the next; not in the feed
  const sw = async (text) => { await p.click('.vl-shorts-head [data-icon="settings"]'); await p.waitForSelector('.vl-opts'); await p.locator('.vl-opts .switch-row', { hasText: text }).first().click(); await p.keyboard.press('Escape'); await p.waitForTimeout(300); };
  await sw('Play on to the next'); await X.plays(0); await X.seek(5.7); await p.waitForTimeout(900); s = await X.now(); ok('«Play on to the next» off: the clip plays again', s.name === CLIPS[0][0] && !s.paused && s.t < 3, s);
  await sw('Play in the feed'); const off = await p.evaluate(() => ({ plays: !!document.querySelector('.vl-shorts.plays'), video: document.querySelectorAll('.vl-shorts video').length, icon: getComputedStyle(document.querySelector('.vl-short-icon')).opacity, side: getComputedStyle(document.querySelector('.vl-short-side')).bottom })); ok('«Play in the feed» off: the feed as before', !off.plays && !off.video && off.icon === '1' && off.side === '8px', off);
  await p.touchscreen.tap(...mid); ok('and a tap opens the full player', !!(await p.waitForSelector('.player-view', { timeout: 8000 }).catch(() => null))); await X.ctx.close();

  /* ---- Arabic ---- */
  X = await open(false, 'ar', true); p = X.p; s = await X.plays(0); await X.loop(true); ok('sound refused before a touch: it plays muted, with a button for the sound', s.muted && !s.paused && await p.isVisible('.vl-live-sound'), s); await p.waitForTimeout(500); await X.shot('muted');
  await p.click('.vl-live-sound', { timeout: 4000 }).catch((e) => ok('the sound button can be pressed', false, e.message)); await p.waitForTimeout(200); s = await X.now(); ok('pressed: the sound is on, the clip goes on, the button gone', !s.muted && !s.paused && !(await p.isVisible('.vl-live-sound')), s);
  await X.seek(2.4); await p.waitForTimeout(700); const lay = await p.evaluate(() => { const c = document.querySelector('.vl-short.showing').getBoundingClientRect(); const bx = (q) => { const e = document.querySelector(`.vl-short.showing ${q}`).getBoundingClientRect(); return { l: Math.round(e.left - c.left), r: Math.round(c.right - e.right), t: e.top, b: e.bottom }; }; return { fill: getComputedStyle(document.querySelector('.vl-live-bar')).direction, side: bx('.vl-short-side'), text: bx('.vl-short-text'), bar: bx('.vl-live-track') }; });
  ok('Arabic: the bar runs left to right, the clip’s buttons above it and under its name', lay.fill === 'ltr' && lay.side.b <= lay.bar.t && lay.text.b <= lay.side.t, lay); await X.shot('upright'); await p.click('.vl-shorts-head [data-icon="settings"]'); await p.waitForSelector('.vl-opts'); await p.waitForTimeout(500); await X.shot('settings'); await p.keyboard.press('Escape'); await X.go(1); s = await X.plays(1); ok('and stays on for the next clip', !s.muted, s); await p.waitForTimeout(400); await X.shot('level'); await X.go(3); await p.waitForSelector('.vl-short.cant'); await p.waitForTimeout(400); await X.shot('cannot'); await X.ctx.close();

  /* ---- a computer ---- */
  X = await open(true, 'en'); p = X.p; s = await X.plays(0); await X.loop(true); const c = await X.feed(); ok('a computer: the clip in sight plays, shown whole', s.name === CLIPS[0][0] && s.fit === 'contain', s); await X.seek(2.4); await p.waitForTimeout(600); await X.shot('upright');
  await p.mouse.move(c.x + c.w / 2, c.y + c.h / 2); await p.mouse.wheel(0, 100); s = await X.plays(1); ok('one notch of the wheel: the next clip', s.name === CLIPS[1][0], s); await p.waitForTimeout(800); await X.shot('level');
  await p.keyboard.press('ArrowDown'); s = await X.plays(2); ok('arrow down: the next', s.name === CLIPS[2][0], s);
  await p.waitForSelector('.vl-short:nth-child(3) .has-img', { timeout: 8000, state: 'attached' }).catch(() => undefined);
  const st = await p.$eval('.vl-short:nth-child(3) .vl-short-pic img', (e) => { const r = e.getBoundingClientRect(), b = e.closest('.vl-short').getBoundingClientRect(); return { fit: getComputedStyle(e).objectFit, w: r.width - b.width, h: r.height - b.height, y: r.y - b.y }; }).catch((e) => e.message); ok('an upright clip’s still lies where its video will, shown whole', st.fit === 'contain' && Math.abs(st.w) < 1 && Math.abs(st.h) < 1 && Math.abs(st.y) < 1, st);
  await p.waitForTimeout(800); await p.keyboard.press('ArrowUp'); s = await X.plays(1); ok('arrow up: the one before', s.name === CLIPS[1][0], s);
  await X.seek(0.3); await p.evaluate(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true })); document.querySelector('.vl-shorts video').dispatchEvent(new Event('ended')); }); await X.plays(2); await p.waitForTimeout(900); s = await X.now(); ok('arrow down just as the clip ends: the next, not the one after it', s.name === CLIPS[2][0], s); const o1 = await X.off(); ok('and it lies exactly in the feed', o1 < 1, o1);
  await p.waitForTimeout(100); await p.keyboard.press('ArrowUp'); await X.plays(1);
  await p.keyboard.press(' '); await p.waitForTimeout(150); s = await X.now(); await p.keyboard.press(' '); q = await X.until((z) => !z.paused); ok('Space pauses and goes on', s.paused && !q.paused, { s, q });
  await p.waitForTimeout(900); await X.go(2); await p.waitForTimeout(60); await X.shot('still'); await X.plays(2); await p.waitForTimeout(400); const o2 = await X.off(); ok('a clip jumped to lies exactly in the feed too', o2 < 1, o2); await X.shot('tall'); await p.focus('.vl-short.showing .vl-short-play'); const seen = []; for (let i = 0; i < 9; i++) { seen.push(await p.evaluate(() => { const e = document.activeElement; return e.closest('.vl-short.showing') ? e.getAttribute('data-icon') || e.className : '-'; })); await p.keyboard.press('Tab'); }
  ok('its buttons are reached by the keyboard: Love, block, details, the player, the bar', ['heart', 'eyeOff', 'info', 'external'].every((k) => seen.includes(k)) && seen.some((k) => /vl-live-bar/.test(k)), seen); await X.shot('keys');
  while (await p.$('.vl-short')) { await p.$eval('.vl-short [data-icon="eyeOff"]', (b) => b.click()); await p.waitForTimeout(80); }
  ok('the last clip taken out: said that none is left, never an empty black feed', await p.locator('.vl-shorts .empty').count() === 1 && !(await p.$('.vl-shorts video'))); await X.ctx.close();

  ok('no page error', !errors.length, errors); await br.close(); web.close(); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
