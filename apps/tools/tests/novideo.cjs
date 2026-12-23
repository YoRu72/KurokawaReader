// node tests/novideo.cjs: on Android mpv is the only video player — no <video> element plays or decodes a video there.
// (One exception since 0.28, by the plan of the leftovers taken from REX Player: Shorts playing in their feed, views/shortsPlay.ts — tests/shortsplay.cjs.)
// Source: every place that makes a <video> is one of the known ones, each for the browser build, the Linux dev shell or
// a computer (a new one fails here until it is placed). On a pretend phone (the plugin faked, its mpv too): Capture's
// results and gallery show a clip as the phone's still (filesThumb), the large view a still with a Play button that
// opens the app's player (mpv) and comes back when it is left; the editor plays in mpv drawn in its box (open with
// box and paused, the box's place sent, hidden and paused under a sheet, shown again after); Files' viewer shows a
// video as its still; and no <video> is in the page at any step. KT_SHOTS=<dir>: dark pictures, 412 and 360 wide, en
// and ar, at 2×. NV_LANG=ar / NV_W=360: one of the four runs only.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const SRC = path.join(__dirname, '..', 'src'); const DIST = path.join(__dirname, '..', 'dist'); const SHOTS = process.env.KT_SHOTS || '';
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 600_000).unref();

/* ---- the source: the known places of a <video>, and why each is not Android's ---- */
const KNOWN = {
  'capture/io.ts': 'the browser build: frames seeked in a hidden <video>',
  'capture/editor.ts': 'the browser build and the dev shell (Android: mpv in the box)',
  'capture/viewer.ts': 'the browser build and the dev shell (Android: a still and the player)',
  'ui/videoStill.ts': 'a tile where video is not mpv-only (Android: the still)',
  'ui/thumbs.ts': "a computer's Files pictures (Android: the plugin's)",
  'theme/bgLib.ts': "a computer's own backgrounds (never on a phone)",
  'theme/bgRun.ts': "a computer's own backgrounds (never on a phone)",
  'views/player.ts': 'the browser build without the Player add-on',
  'player/engine.ts': 'the web engine: a shell without mpv (Android ships it)',
  'anime/providers.ts': "the browser build's codec question",
  'video/jellyfinRemote.ts': "the codec question (HLS), asked only off Android and a computer's shell",
  'views/videos.ts': "the codec question (HLS), asked only off Android and a computer's shell",
  'ui/screensaver.ts': "the screensaver's «Your pictures» videos (left out on Android)",
  'views/shortsPlay.ts': 'the one exception, on a phone and on Windows too: Shorts in the feed («Play in the feed», on; a clip it cannot play goes to mpv)',
  'gif/result.ts': "a made MP4 looping in its result (Android: its still, src/gif/result.ts)",
  'player/cutTimeline.ts': "the clip sheet's timeline pictures grabbed from a silent copy (player/cut.ts: never on Android)",
};
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.ts$/.test(e.name) ? [path.join(d, e.name)] : []));
const found = {};
for (const f of walk(SRC)) { const n = (fs.readFileSync(f, 'utf8').match(/h\('video'|createElement\('video'\)/g) || []).length; if (n) found[path.relative(SRC, f).replace(/\\/g, '/')] = n; }
const strange = Object.keys(found).filter((k) => !KNOWN[k] || found[k] > 1);
ok('every <video> made in the source is a known one, once each (none for Android but the Shorts feed)', !strange.length, { strange, found });
ok('every known place still has its one (or the list is cleaned)', Object.keys(KNOWN).every((k) => found[k] === 1), Object.keys(KNOWN).filter((k) => found[k] !== 1));

/* ---- the pretend phone ---- */
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.ttf': 'font/ttf' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p === '/') p = '/index.html';
  const f = path.join(DIST, p); if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const PICS = '/storage/emulated/0/Pictures/Kurokawa/Made-up Show', EP = '/storage/emulated/0/Movies/Made-up Show - 01.mkv';
const PHONE = ([lang, PICS, EP]) => {
  window.__calls = []; window.__thumbs = []; window.__box = []; const ls = {};
  const emit = (d) => (ls.mpv || []).forEach((f) => f(d)); let pos = 0;
  // (Made-up pictures: a gradient with a word, what the phone's frame reader would give.)
  const pic = (word, hue) => { const c = document.createElement('canvas'); c.width = 640; c.height = 360; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 640, 360); gr.addColorStop(0, `hsl(${hue} 45% 32%)`); gr.addColorStop(1, `hsl(${(hue + 70) % 360} 40% 18%)`); g.fillStyle = gr; g.fillRect(0, 0, 640, 360); g.fillStyle = 'rgba(255,255,255,.85)'; g.font = '600 44px sans-serif'; g.fillText(word, 40, 200); return c.toDataURL('image/jpeg', 0.8); };
  const names = ['Made-up Show - 01 - 00.05.12.png', 'Made-up Show - 01 - clip 00.07.mp4'];
  const api = {
    addListener: async (ev, fn) => { (ls[ev] ||= []).push(fn); return { remove() { ls[ev] = (ls[ev] || []).filter((x) => x !== fn); } }; },
    list: async () => ({ tasks: [] }), defaultDir: async () => ({ dir: '/storage/emulated/0/Download/Kurokawa' }), clipsDir: async () => ({ dir: '/storage/emulated/0/Movies/KUROKAWACLIPS' }), captureWorkDir: async () => ({ dir: '/data/kt/capture-work' }),
    localUrl: async ({ path }) => ({ url: /\.png$/.test(path) ? pic('still', 200) : `http://127.0.0.1:1/file?p=${encodeURIComponent(path)}` }),
    ffmpeg: async () => ({ code: 1, log: 'not here' }), ffmpegCancel: async () => ({}),
    ffprobe: async () => ({ json: JSON.stringify({ format: { duration: '24' }, streams: [{ index: 0, codec_type: 'video', codec_name: 'h264', width: 640, height: 360, avg_frame_rate: '24/1' }] }) }),
    filesList: async ({ path }) => { const xs = path === PICS ? names.map((n) => ({ name: n, path: `${PICS}/${n}`, dir: false, size: 1e6, mtime: 1760000000000, ext: n.split('.').pop() })) : path === '/storage/emulated/0/Movies' ? [{ name: 'Made-up Show - 01.mkv', path: EP, dir: false, size: 7e8, mtime: 1760000000000, ext: 'mkv' }, { name: 'poster.jpg', path: '/storage/emulated/0/Movies/poster.jpg', dir: false, size: 2e5, mtime: 1760000000000, ext: 'jpg' }] : []; return { exists: true, items: xs, entries: xs }; },
    filesRoots: async () => ({ allFiles: true, roots: [{ kind: 'phone', path: '/storage/emulated/0', name: 'Phone', readable: true, free: 12e9, total: 64e9 }] }),
    filesStat: async ({ path }) => ({ name: path.split('/').pop(), path, exists: true, dir: false, size: 1e6, mtime: 1760000000000, readable: true, writable: true }),
    filesThumb: async ({ path, px }) => { window.__thumbs.push({ path, px }); return { url: /\.jpg$/.test(path) ? pic('poster', 20) : pic(/clip/.test(path) ? 'clip frame' : 'episode frame', /clip/.test(path) ? 280 : 150) }; },
    filesAccess: async () => ({ all: true }),
    // (mpv: shipped in the APK; it answers as KtMpv does, with the place and the pause told back.)
    mpvAvailable: async () => ({ available: true, bundled: true }),
    mpvOpen: async (o) => { window.__calls.push(['open', o.url, o.options]); pos = 0; setTimeout(() => { emit({ event: 'loaded' }); emit({ prop: 'duration', value: 24 }); emit({ prop: 'time-pos', value: 0 }); emit({ prop: 'track-list', value: '[]' }); if (o.options.paused === false) emit({ prop: 'pause', value: false }); }, 30); },
    mpvSet: async (o) => { window.__calls.push(['set', o.name, o.value]); if (o.name === 'pause') emit({ prop: 'pause', value: o.value === 'yes' || o.value === 'true' }); },
    mpvCommand: async (o) => { window.__calls.push(['cmd', ...o.args]); if (o.args[0] === 'seek') { pos = Number(o.args[1]); emit({ prop: 'time-pos', value: pos }); emit({ event: 'restart' }); } },
    mpvGet: async ({ name }) => ({ value: name === 'duration' ? '24' : name === 'time-pos' ? String(pos) : name === 'track-list' ? '[]' : null }),
    mpvClose: async () => { window.__calls.push(['close']); }, mpvTimeRate: async () => ({}),
    mpvBox: async (o) => { window.__box.push(o); },
  };
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) }, PluginHeaders: [] };
  try {
    localStorage.setItem('kr.lang', lang);
    if (!sessionStorage.getItem('nv-init')) {
      sessionStorage.setItem('nv-init', '1');
      localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'files'], navOrder: ['downloads'], playerWith: 'app', capture: { presets: [], section: { auto: false, side: false, keep: true } } }));
      const at = 1760000000000;
      localStorage.setItem('kt.capture.lib', JSON.stringify({ v: 1, episodes: [{ id: 'ep1', src: EP, name: 'Made-up Show - 01.mkv', size: 7e8, mtime: at, addedAt: at, state: 'saved', info: { width: 640, height: 360, duration: 24, subs: 0 },
        batches: [{ id: 'b1', dir: PICS, at, items: [{ kind: 'still', path: `${PICS}/${names[0]}`, name: names[0], t: 312, at }, { kind: 'clip', path: `${PICS}/${names[1]}`, name: names[1], t: 7, end: 12, at: at + 1 }] }] }] }));
    }
  } catch { /* blank */ }
};

const noVideo = (p) => p.evaluate(() => document.querySelectorAll('video').length === 0);
async function run(br, port, lang, W) {
  const H = W === 412 ? 900 : 800; const L = `${lang} ${W}`;
  const ctx = await br.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, colorScheme: 'dark' });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
  const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(15000);
  await p.addInitScript(PHONE, [lang, PICS, EP]);
  const shot = async (name) => { if (!SHOTS) return; await p.waitForTimeout(350); await p.screenshot({ path: path.join(SHOTS, `${name}-${W}-${lang}.png`) }); };
  const sawVideo = []; const watch = async (where) => { if (!(await noVideo(p))) sawVideo.push(where); };
  // (The tabs slide away while the page is read down — ui/phoneHeader.ts —: read up to its top first, as a reader does.)
  const tab = async (name) => { await p.evaluate(() => { document.querySelector('.cap-section').scrollTop = 0; }); await p.waitForSelector('.cap-tabs:not(.away)'); await p.click(`.cap-tabs [data-tab="${name}"]`); };
  await p.goto(`http://127.0.0.1:${port}/#/capture`); await p.waitForSelector('.cap-view .cap-ep', { timeout: 40000 });
  // The episode's results: the clip as its still.
  await p.click('.cap-ep [data-act="results"]'); await p.waitForSelector('.cap-rtile[data-kind="clip"]');
  await p.waitForFunction(() => /^data:/.test(document.querySelector('.cap-rtile[data-kind="clip"] img[data-still]')?.src || ''));
  ok(`${L}: results — the clip shown as the phone's still`, await p.evaluate(() => !!document.querySelector('.cap-rtile[data-kind="clip"] img[data-still]')));
  await watch('results'); await shot('results');
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  // The gallery: the same; the large view a still and a Play button.
  await tab('gallery'); await p.waitForSelector('.cap-gallery .cap-rtile[data-kind="clip"] img[data-still]');
  await p.waitForFunction(() => /^data:/.test(document.querySelector('.cap-gallery .cap-rtile[data-kind="clip"] img')?.src || ''));
  ok(`${L}: gallery — the clip's still asked of the phone for that file`, await p.evaluate((f) => window.__thumbs.some((x) => x.path === f && x.px === 320), `${PICS}/Made-up Show - 01 - clip 00.07.mp4`));
  await watch('gallery'); await shot('gallery');
  await p.click('.cap-gallery .cap-rtile[data-kind="clip"]'); await p.waitForSelector('.cap-viewer .cap-view-play:not([hidden])');
  await p.waitForFunction(() => /^data:/.test(document.querySelector('.cap-viewer .cap-view-img')?.src || ''));
  const pb = await p.$eval('.cap-view-play', (e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height }; });
  ok(`${L}: the large view — a clip is its still with a Play button (48 px or more)`, pb.w >= 48 && pb.h >= 48, pb);
  await watch('viewer'); await shot('viewer-clip');
  await p.click('.cap-view-play'); await p.waitForSelector('.kt-player'); await p.waitForFunction(() => window.__calls.some((c) => c[0] === 'open' && /clip/.test(c[1])), null, { timeout: 8000 }).catch(() => undefined);
  const pl = await p.evaluate(() => ({ hidden: document.querySelector('.cap-viewer')?.hidden, open: window.__calls.filter((c) => c[0] === 'open').pop() }));
  ok(`${L}: Play — the app's player opens on the clip in mpv (not boxed), the large view hidden under it`, pl.hidden === true && !!pl.open && /clip 00\.07\.mp4$/.test(pl.open[1]) && !pl.open[2].box, pl);
  await watch('player'); await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('.kt-player'));
  await p.waitForFunction(() => document.querySelector('.cap-viewer') && !document.querySelector('.cap-viewer').hidden, null, { timeout: 5000 }).catch(() => undefined);
  ok(`${L}: the player left — the large view is back`, await p.evaluate(() => !!document.querySelector('.cap-viewer') && !document.querySelector('.cap-viewer').hidden));
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  // The editor: mpv in the box.
  await tab('editor'); await p.waitForSelector('.cap-ed-screen .kt-mpv-video', { timeout: 15000 }).catch(() => undefined);
  await p.waitForFunction(() => window.__box.length > 0, null, { timeout: 8000 }).catch(() => undefined);
  const ed = await p.evaluate(() => { const o = window.__calls.filter((c) => c[0] === 'open').pop(); const s = document.querySelector('.cap-ed-screen').getBoundingClientRect(); const b = window.__box[window.__box.length - 1]; return { open: o && { url: o[1], box: o[2].box, paused: o[2].paused }, el: !!document.querySelector('.cap-ed-screen .kt-mpv-video'), on: document.documentElement.classList.contains('kt-mpv-on'), b, s: { l: s.left, t: s.top, w: s.width, h: s.height } }; });
  ok(`${L}: editor — the episode opened in mpv, in a box, paused`, !!ed.open && ed.open.url === EP && ed.open.box === true && ed.open.paused === true && ed.el, ed.open);
  ok(`${L}: editor — the page stays opaque (not the player's see-through page)`, !ed.on);
  ok(`${L}: editor — the box's place sent: the screen's, shown`, !!ed.b && ed.b.show === true && Math.abs(ed.b.left - ed.s.l) < 1 && Math.abs(ed.b.top - ed.s.t) < 1 && Math.abs(ed.b.width - ed.s.w) < 1 && ed.b.dpr === 2 && ed.b.radius > 0, ed);
  await watch('editor'); await shot('editor');
  await p.click('[data-act="play"]'); await p.waitForTimeout(250);
  ok(`${L}: editor — Play asks mpv`, await p.evaluate(() => window.__calls.some((c) => c[0] === 'set' && c[1] === 'pause' && c[2] === 'no')));
  await p.click('[data-act="open-export"]'); await p.waitForSelector('.sheet .cap-ed-export'); await p.waitForTimeout(500);
  const under = await p.evaluate(() => ({ b: window.__box[window.__box.length - 1], paused: window.__calls.filter((c) => c[0] === 'set' && c[1] === 'pause').pop() }));
  ok(`${L}: editor — a sheet over it: the picture hidden and paused`, !!under.b && under.b.show === false && under.paused?.[2] === 'yes', under);
  await watch('export'); await p.keyboard.press('Escape'); await p.waitForTimeout(500);
  ok(`${L}: editor — the sheet closed: the picture shown again`, await p.evaluate(() => window.__box[window.__box.length - 1]?.show === true));
  // Leaving the editor lets mpv go.
  await tab('gallery'); await p.waitForTimeout(300);
  ok(`${L}: editor left — mpv closed`, await p.evaluate(() => window.__calls[window.__calls.length - 1]?.[0] === 'close' || window.__calls.slice(-4).some((c) => c[0] === 'close')));
  // Files: a video in the viewer is its still.
  await p.goto(`http://127.0.0.1:${port}/#/files?p=${encodeURIComponent('/storage/emulated/0/Movies')}`); await p.waitForSelector('.files-row');
  await p.click('.files-row:has-text("poster.jpg") .files-main'); await p.waitForSelector('.files-viewer');
  await p.click('.files-viewer-bar button >> nth=-1'); await p.waitForSelector('.files-viewer-play:not([hidden])');
  await p.waitForFunction(() => /^data:/.test(document.querySelector('.files-viewer-img')?.src || ''));
  ok(`${L}: Files' viewer — a video is the phone's still (large) with Play`, await p.evaluate((f) => window.__thumbs.some((x) => x.path === f && x.px === 1280), EP));
  await watch('files viewer'); await shot('files-viewer');
  ok(`${L}: no <video> in the page at any step`, !sawVideo.length, sawVideo);
  ok(`${L}: no page errors`, !errors.length, errors);
  await ctx.close();
}

(async () => {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const port = server.address().port;
  const br = await chromium.launch();
  try { for (const lang of (process.env.NV_LANG ? [process.env.NV_LANG] : ['en', 'ar'])) for (const W of (process.env.NV_W ? [Number(process.env.NV_W)] : [412, 360])) await run(br, port, lang, W); }
  catch (e) { ok('ran to the end', false, String(e && e.stack || e).slice(0, 600)); }
  await br.close(); server.close();
  console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})();
