// node tests/pcmpvengine.cjs [--shots <dir>] — a computer's playback engine (M4), with fakes only (the desktop bridge a
// stand-in whose mpv is there or not, and whose mpv can fail):
//   · Settings → Player → Video & decoder (en, ar): no engine choice (mpv is the player); every on/off a switch; nothing
//     yellow, amber or orange; Arabic right to left; a shell without the mpv pack where libmpv-2.dll did not load: the
//     message first, with the shell's reason;
//   · a shell without mpv (not Windows): the web view's own player, nothing said; a stored «pcEngine: 'web'» ignored;
//   · playing with mpv there: the source's headers reach the shell as they are (not as an mpv option) with the reader's
//     mpv.conf lines (`extra`); mpv stopping («persistent-event-errors») is recovery's — a retry in software, then the
//     failure screen (never the web view).
//   · playing with mpv there (en, ar): the sound choices as one af chain and the delay, the picture's look as mpv's
//     properties, chapter marks from mpv's chapter list, the stats panel from mpv's properties, Space held → 2×.
//   · frames on mpv: the frame strip's steps and saves through mpv; a line the page draws put on mpv's frame
//     (mpvFrame); the Capture panel seen over mpv;
//   · streams: a torrent's stream let go only after mpv let go of it; mpv with no first frame → software → the failure screen.
//   · M9 (Windows): mpv's files' line first in Video & decoder (not downloaded / downloading / ready, en + ar), and a
//     play with them missing fetching them at once through the download card — or, the fetch failing, nothing played
//     and «mpv's files are missing» said (never the web view).
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist'); const CLIP = path.join(__dirname, 'fixtures', 'clip-320x180.webm');
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })();
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 420000).unref();
const GAPS = process.env.KT_GAPS; const gapShot = async (p, name) => { if (!GAPS) return; fs.mkdirSync(GAPS, { recursive: true }); await p.waitForTimeout(400); await p.screenshot({ path: path.join(GAPS, `${name}.png`), fullPage: true }); };
const shot = async (p, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await p.waitForTimeout(400); await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };
/** A colour in the yellow-to-orange band (hue 20–65°, saturated enough to read as such). */
const warm = (c) => { const m = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/.exec(c); if (!m || m[4] === '0') return false; const [r, g, b] = [m[1], m[2], m[3]].map(Number); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx - mn < 60) return false;
  const hh = mx === r ? ((g - b) / (mx - mn)) * 60 : mx === g ? (2 + (b - r) / (mx - mn)) * 60 : (4 + (r - g) / (mx - mn)) * 60; const hue = (hh + 360) % 360; return hue >= 20 && hue <= 65; };

(async () => {
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    if (p === '/sub.srt') { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('1\n00:00:00,000 --> 00:10:00,000\nA line the page draws\n'); return; }
    const f = p === '/clip' ? CLIP : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webm': 'video/webm', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream';
    const size = fs.statSync(f).size; const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    if (m && /^video/.test(type)) { const a = Number(m[1]); const b = m[2] ? Number(m[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
    res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
  }).listen(0); const base = `http://127.0.0.1:${web.address().port}`;
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  // (This test's own packs file: the Windows mpv pack beside Android's, never fetched.)
  const PACKS = { versions: { mpv: 'android-tag' }, packs: { mpv: { 'arm64-v8a': { file: 'a.zip', size: 1, sha256: 'a' }, 'win32-x64': { file: 'KurokawaTools-pack-mpv-win32-x64.gz', size: 47967426, sha256: '2ad4afc781cba0aa3e97d861d3cc4cbceebecaff03e3a189a0528d39d1903b7f', version: '20261020' } } } };
  /** `mpv`: 'missing' (libmpv-2.dll not found), 'nopack' (the same on a shell without packs), 'fails' (opens, then
   *  stops answering), 'pack' / 'packfail' (Windows: the mpv pack offered, fetched — or failing — by a fake install). */
  const ctxOf = async (lang, mpv, settings = {}, prefs = {}, tasks = []) => {
    const ctx = await br.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2, colorScheme: 'dark' });
    await ctx.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.fulfill({ status: 404, body: '' })));
    await ctx.route('**/KurokawaTools-packs.json', (r) => r.fulfill({ status: 200, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify(PACKS) }));
    await ctx.addInitScript(([lang, mpv, settings, prefs, tasks, base]) => {
      if (!localStorage.getItem('seeded')) { localStorage.setItem('seeded', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang, uiMode: 'dark', playerPauseOverlay: false, ...settings })); localStorage.setItem('kt.player', JSON.stringify(prefs)); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); }
      const any = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : async () => undefined) });
      window.__opens = []; let cb = null;
      // ('pack' / 'packfail': Windows without libmpv-2.dll whose mpv pack the release offers; the fake install moves its
      // bar and then mpv is there — or fails half-way. Nothing is ever fetched: the packs file is this test's own.)
      const PACK = mpv === 'pack' || mpv === 'packfail'; const PLAYS = mpv === 'works' || mpv === 'noframe' || mpv === 'pack'; window.__packInstalls = [];
      window.kurokawaTools = any({ platform: 'desktop', available: true, os: mpv === 'nopack' ? 'linux' : 'windows', list: async () => tasks, onTasks: (c) => { c(tasks); return () => {}; }, on: () => () => {}, defaultDir: async () => '/d',
        mpvAvailable: async () => (mpv === 'missing' || mpv === 'nopack' || (PACK && !window.__mpvPack) ? { available: false, reason: 'libmpv-2.dll not found' } : { available: true, path: 'C:/kt/libmpv-2.dll' }),
        onMpv: (c) => { cb = c; return () => { cb = null; }; },
        ...(settings.ktTestShaders ? { packStatus: async () => ({ ffmpeg: { version: '1', size: 1 }, python: { version: null, size: 0 }, deno: { version: null, size: 0 }, gif: { version: null, size: 0 }, mpv: { version: '20261020', size: 1 }, shaders: { version: '1', size: 806675, dir: 'C:\\kt\\packs\\shaders' }, platform: 'win32', arch: 'x64' }) } : {}),
        mpvLog: async () => ({ text: '[cplayer] Playing: https://cdn.example/secret/dir/video.mkv?token=abc\n[vo/gpu-next] Using d3d11\n' }),
        mpvAudioDevices: async () => ({ devices: [{ name: 'wasapi/{hdmi}', description: 'LG TV (HDMI)' }, { name: 'wasapi/{bt}', description: 'Headphones (Bluetooth)' }] }),
        // (Two screens as the shell lists them — mpvwin/monitors.rs: a 4K one at 150 % (the primary), a TV beside it.)
        mpvMonitors: async () => [{ id: 'MONITOR\\DEL42A3\\{1}', device: '\\\\.\\DISPLAY1', name: 'DELL U2723QE', primary: true, x: 0, y: 0, width: 3840, height: 2160, scale: 1.5 }, { id: 'MONITOR\\GSM7706\\{2}', device: '\\\\.\\DISPLAY2', name: 'LG TV SSCR2', primary: false, x: 3840, y: 0, width: 1920, height: 1080, scale: 1 }],
        mpvWindowFront: async () => { window.__front = (window.__front || 0) + 1; },
        mpvOpen: async (o) => { window.__opens.push(o); if (PLAYS) { window.__playMpv(); return; } setTimeout(() => cb && cb({ error: 'persistent-event-errors' }), 300); },
        mpvGet: async (o) => ({ value: PLAYS && o.name in window.__mpv ? window.__mpv[o.name] : null }), writeTempBytes: async (o) => `/tmp/kurokawa-clip/${o.sub}/${o.name}`,
        saveBytes: async (o) => { window.__saved.push({ dir: o.dir, name: o.name, n: o.b64.length }); return { path: `/d/Kurokawa/${o.dir}/${o.name}` }; }, openPath: async (p) => { window.__opened = p; }, revealPath: async (p) => { window.__revealed = p; },
        ...(PACK ? {
          packStatus: async () => ({ ffmpeg: { version: '1', size: 1 }, python: { version: null, size: 0 }, deno: { version: null, size: 0 }, gif: { version: null, size: 0 }, mpv: { version: window.__mpvPack ? '20261020' : null, size: window.__mpvPack ? 121074176 : 0 }, platform: 'win32', arch: 'x64' }),
          onPackProgress: (c) => { window.__packCb = c; return () => { window.__packCb = null; }; }, packCancel: async () => undefined,
          packInstall: async (o) => { window.__packInstalls.push(o); const T = 47967426; for (let i = 1; i <= 10; i++) { await new Promise((r) => setTimeout(r, 400)); if (mpv === 'packfail' && i === 4) throw new Error('HTTP 503'); if (window.__packCb) window.__packCb({ name: o.name, done: Math.round((T * i) / 10), total: T }); } window.__mpvPack = true; },
        } : {}),
        ...(PLAYS ? {
          mpvSet: async (o) => { window.__sets.push([o.name, o.value]); window.__mpv[o.name] = o.value; if (['speed', 'volume'].includes(o.name)) window.__ev({ prop: o.name, value: Number(o.value) }); if (['pause', 'mute'].includes(o.name)) window.__ev({ prop: o.name, value: o.value === 'yes' }); },
          mpvCommand: async (o) => { window.__cmds.push(o.args); if (o.args[0] === 'seek') { window.__mpv['time-pos'] = o.args[1]; window.__ev({ prop: 'time-pos', value: Number(o.args[1]) }); window.__ev({ event: 'restart' }); } },
          mpvShot: async (o) => { window.__shots.push(o); return { name: o.name, path: 'C:/Users/u/Pictures/Kurokawa/' + o.name, mime: 'image/png' }; },
          mpvFrame: async (o) => { window.__frames.push(o); const c = document.createElement('canvas'); c.width = 64; c.height = 36; const g = c.getContext('2d'); g.fillStyle = '#336'; g.fillRect(0, 0, 64, 36); return { url: c.toDataURL('image/png') }; },
          mpvClose: async () => { await new Promise((r) => setTimeout(r, 150)); window.__order.push('mpvClose'); window.__closed = (window.__closed || 0) + 1; clearInterval(window.__tick); },
          streamUrl: async (o) => { window.__order.push('streamUrl'); return { url: `${base}/clip` }; }, streamDone: async (o) => { window.__order.push('streamDone:' + o.id); },
          // (Picture in picture: the shell says where mpv's picture is now, as mpvwin/pip.rs does.)
          mpvRect: async (o) => { window.__rects.push(o); },
          mpvPipEnter: async (o) => { window.__pip.push(['enter', o]); window.__ev({ event: 'pip', on: true }); },
          mpvPipExit: async (o) => { window.__pip.push(['exit', o]); window.__ev({ event: 'pip', on: false }); window.__ev({ event: 'geom' }); },
          mpvPipFullscreen: async () => { window.__pip.push(['full']); window.__pipFull = !window.__pipFull; return window.__pipFull; },
        } : {}) });
      // ('works': mpv as it answers — the file loaded, the picture's size, the tracks, the chapters, the place moving;
      // the stats panel's numbers as mpv's properties.)
      window.__pip = []; window.__rects = []; window.__sets = []; window.__cmds = []; window.__shots = []; window.__frames = []; window.__order = []; window.__saved = [];
      window.__ev = (e) => cb && cb(e);
      window.__mpv = { duration: '96.000000', 'time-pos': '0.000000', pause: 'no', 'video-params/w': '1920', 'video-params/h': '1080', 'video-codec': 'h264 (H.264 / AVC / MPEG-4 AVC / MPEG-4 part 10)', 'audio-codec-name': 'aac',
        'hwdec-current': 'd3d11va', 'video-bitrate': '4815000', 'audio-bitrate': '128000', 'decoder-frame-drop-count': '0', 'frame-drop-count': '3', 'estimated-vf-fps': '23.976', 'container-fps': '23.976', 'cache-buffering-state': '100',
        'video-dec-params/gamma': 'bt.1886', 'video-dec-params/primaries': 'bt.709', 'video-dec-params/w': '1920', 'video-dec-params/h': '1080', 'target-colorspace-hint-mode': 'target', 'audio-device-list': JSON.stringify([{ name: 'auto', description: 'Autoselect device' }, { name: 'wasapi/{hdmi}', description: 'LG TV (HDMI)' }]),
        'chapter-list': JSON.stringify([{ title: 'Intro', time: 0 }, { title: 'Opening', time: 12 }, { title: 'Episode', time: 40 }, { title: 'Ending', time: 80 }]),
        'track-list': JSON.stringify([{ id: 1, type: 'video', codec: 'h264', selected: true }, { id: 1, type: 'audio', codec: 'aac', lang: 'jpn', selected: true, 'demux-channel-count': 2 }]) };
      window.__playMpv = () => setTimeout(() => {
        // ('noframe': mpv plays — its place moves, its sound — but no picture ever comes: no video-params.)
        if (mpv === 'noframe') { delete window.__mpv['video-params/w']; delete window.__mpv['video-params/h']; }
        for (const k of ['duration', 'video-params/w', 'video-params/h']) if (k in window.__mpv) window.__ev({ prop: k, value: Number(window.__mpv[k]) });
        window.__ev({ prop: 'track-list', value: window.__mpv['track-list'] }); window.__ev({ prop: 'pause', value: false }); window.__ev({ event: 'loaded' });
        clearInterval(window.__tick); window.__tick = setInterval(() => { if (window.__mpv.pause === 'yes') return; const tp = Number(window.__mpv['time-pos']) + 0.25 * Number(window.__mpv.speed || 1); window.__mpv['time-pos'] = String(tp); window.__ev({ prop: 'time-pos', value: tp }); }, 250);
      }, 200);
    }, [lang, mpv, settings, prefs, tasks, base]);
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
    await p.goto(`${base}/#/`); await p.waitForTimeout(800);
    return { ctx, p };
  };
  const toasts = (p) => p.evaluate(() => [...document.querySelectorAll('.toast, [role="status"]')].map((e) => e.textContent).join(' | '));

  // ---- Settings → Player → Video & decoder
  for (const lang of ['en', 'ar']) {
    const { ctx, p } = await ctxOf(lang, 'nopack');
    await p.goto(`${base}/#/settings/player/decoding`); await p.waitForSelector('#player .set-sub[data-sub="decoding"] .kt-pc-engine-missing:not([hidden])', { timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(500);
    const r = await p.evaluate(() => { const sec = document.querySelector('#player .set-sub[data-sub="decoding"]'); const w = sec?.querySelector('.kt-pc-engine-missing'); const rows = [...sec.querySelectorAll('.row')];
      const boxes = [...sec.querySelectorAll('input[type=checkbox]')]; const cols = [...sec.querySelectorAll('*')].flatMap((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor]);
      return { shown: !!sec && !sec.hidden, row: !!sec.querySelector('.kt-pc-engine, [data-row="pcEngine"]'), firstWarn: rows[0] === w, text: sec.textContent, notSwitch: boxes.filter((i) => i.getAttribute('role') !== 'switch').length, cols, rtl: getComputedStyle(sec).direction === 'rtl', warn: !!w && !w.hidden, warnText: w?.textContent }; });
    ok(`settings ${lang}: no engine choice (no «HTML5» anywhere); libmpv-2.dll missing: the message first, with the shell's reason`, r.shown && !r.row && r.firstWarn && !/HTML5/.test(r.text) && r.warn && /libmpv-2\.dll not found/.test(r.warnText), r);
    ok(`settings ${lang}: every on/off a switch; nothing yellow, amber or orange; ${lang === 'ar' ? 'right to left' : 'left to right'}`, !r.notSwitch && !r.cols.filter(warm).length && r.rtl === (lang === 'ar'), { ...r, cols: r.cols.filter(warm) });
    await shot(p, `settings-engine-${lang}`);
    // (The flight recorder's report carries mpv's log after the events, redacted as they are.)
    if (lang === 'en') {
      await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
      await p.goto(`${base}/#/settings`); await p.waitForTimeout(400); await p.evaluate(() => [...document.querySelectorAll('button')].find((b) => /Flight recorder/.test(b.textContent)).click()); await p.waitForSelector('.sheet .recorder-log', { timeout: 5000 }).catch(() => undefined);
      await p.locator('.sheet .sheet-actions .btn.primary').click(); await p.waitForTimeout(400); const rep = await p.evaluate(() => navigator.clipboard.readText()).catch((e) => String(e));
      ok('the report: mpv\'s log after the events, its links and secrets cut', /\n--- mpv\.log ---\n\[cplayer\] Playing: https:\/\/cdn\.example\/…\n\[vo\/gpu-next\] Using d3d11/.test(rep) && !/secret|token=abc/.test(rep), rep.slice(-300));
    }
    ok(`settings ${lang}: no page errors`, !p.errs.length, p.errs); await ctx.close();
  }

  // ---- M9 (Windows): the mpv pack under the engine row — not downloaded (its size, Download), downloading (how far),
  // ready — in both languages; the release's file named by the packs file, never fetched here.
  for (const lang of ['en', 'ar']) {
    const { ctx, p } = await ctxOf(lang, 'pack');
    await p.goto(`${base}/#/settings/player/decoding`); await p.waitForSelector('#player .kt-pc-engine-pack[data-state="none"]', { timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(400);
    const line = () => p.evaluate(() => { const r = document.querySelector('#player .kt-pc-engine-pack'); const b = r?.querySelector('[data-act="get-mpv"]'); const cols = r ? [r, ...r.querySelectorAll('*')].flatMap((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor]) : [];
      return { state: r?.dataset.state, text: r?.textContent, button: !!b && !b.hidden, first: [...document.querySelectorAll('#player .set-sub[data-sub="decoding"] .row')][0] === r, rtl: r ? getComputedStyle(r).direction === 'rtl' : null, cols, missing: !document.querySelector('#player .kt-pc-engine-missing')?.hidden }; }).then((x) => ({ ...x, cols: undefined, warn: x.cols.filter(warm).length }));
    const r0 = await line();
    ok(`mpv pack ${lang}: first in Video & decoder, not downloaded with its size and a Download button; no other message`, r0.state === 'none' && r0.button && r0.first && /46 MB|٤٦/.test(r0.text) && !r0.missing && !r0.warn && r0.rtl === (lang === 'ar'), r0);
    await shot(p, `m9-engine-not-downloaded-${lang}`);
    await p.click('#player [data-act="get-mpv"]'); await p.waitForSelector('#player .kt-pc-engine-pack[data-state="getting"]', { timeout: 5000 }).catch(() => undefined); await p.waitForTimeout(1300);
    const r1 = await line();
    ok(`mpv pack ${lang}: Download → downloading with how far, the button gone`, r1.state === 'getting' && !r1.button && /%|٪/.test(r1.text), r1);
    await shot(p, `m9-engine-downloading-${lang}`);
    await p.waitForSelector('#player .kt-pc-engine-pack[data-state="ready"]', { timeout: 15000 }).catch(() => undefined);
    const r2 = await line(); const inst = await p.evaluate(() => window.__packInstalls);
    ok(`mpv pack ${lang}: ready once in; the install asked for the release's file with the packs file's SHA-256 and build`, r2.state === 'ready' && !r2.button && inst.length === 1 && inst[0].name === 'mpv' && /\/releases\/download\/tools-v[^/]+\/KurokawaTools-pack-mpv-win32-x64\.gz$/.test(inst[0].url) && inst[0].sha256 === PACKS.packs.mpv['win32-x64'].sha256 && inst[0].version === '20261020', { r2, inst });
    await shot(p, `m9-engine-ready-${lang}`);
    ok(`mpv pack ${lang}: no page errors`, !p.errs.length, p.errs); await ctx.close();
  }
  // ---- M9: a play with mpv's files missing (an old copy, the DLL deleted): the card fetches them at once, saying why,
  // then mpv plays; the fetch failing (Not now after it): nothing plays, «mpv's files are missing» said — never the web view.
  // (A stored «pcEngine: 'web'» from before is ignored.)
  for (const mode of ['pack', 'packfail']) {
    const { ctx, p } = await ctxOf('en', mode, { pcEngine: 'web' });
    await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Harbour Lights S01E01' } })), `${base}/clip`);
    await p.waitForSelector('.get-card', { timeout: 15000 }).catch(() => undefined);
    // (Read as soon as it says how far it is: the failing fetch breaks off 1.6 s in.)
    await p.waitForFunction(() => /46 MB/.test(document.querySelector('.get-card.running')?.textContent ?? ''), null, { timeout: 5000 }).catch(() => undefined);
    const card = await p.evaluate(() => ({ text: document.querySelector('.get-card')?.textContent ?? null, running: !!document.querySelector('.get-card.running'), installs: window.__packInstalls.length }));
    ok(`files missing (${mode}): the card says mpv's files are missing and fetches them at once, its size shown`, !!card.text && /mpv's files are missing or damaged/.test(card.text) && /46 MB/.test(card.text) && card.running && card.installs === 1, card);
    if (mode === 'pack') {
      await shot(p, 'm9-first-play-downloading-en');
      await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(600);
      const r = await p.evaluate(() => ({ mpv: !!document.querySelector('.kt-mpv-video'), opens: window.__opens.length, video: !!document.querySelector('.kt-player video:not(.kt-mpv-video)') }));
      ok('files missing: once they are in, mpv plays it (not the web view, though «web» was stored)', r.mpv && r.opens === 1 && !r.video, r);
    } else {
      await p.waitForSelector('.get-card .get-status:not([hidden])', { timeout: 10000 }).catch(() => undefined);
      const st = await p.evaluate(() => document.querySelector('.get-card .get-status')?.textContent);
      await p.click('.get-card .get-actions .btn.text'); await p.waitForTimeout(2000);
      const r = await p.evaluate(() => ({ player: !!document.querySelector('.kt-player'), video: !!document.querySelector('.kt-player video'), opens: window.__opens.length }));
      const ts = await toasts(p);
      ok('files missing, the fetch failing: its reason in the card; Not now → nothing plays (no web view), «mpv\'s files are missing» said', /503/.test(st || '') && !r.player && !r.video && !r.opens && /mpv's files are missing/.test(ts), { st, r, ts });
    }
    ok(`files missing (${mode}): no page errors`, !p.errs.length, p.errs); await ctx.close();
  }

  // ---- a shell without mpv and no mpv pack (not Windows): the web view's own player, nothing said
  { const { ctx, p } = await ctxOf('en', 'nopack');
    await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Harbour Lights S01E01' } })), `${base}/clip`);
    await p.waitForSelector('.kt-player video', { timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(1000);
    const r = await p.evaluate(() => ({ video: !!document.querySelector('.kt-player video'), mpv: !!document.querySelector('.kt-mpv-video'), opens: window.__opens.length, card: !!document.querySelector('.get-card') }));
    const ts = await toasts(p);
    ok('no mpv on this shell (not Windows): the web view\'s own player plays it, no card, nothing said', r.video && !r.mpv && !r.opens && !r.card && !/mpv/.test(ts), { r, ts });
    ok('no mpv (not Windows): no page errors', !p.errs.length, p.errs); await ctx.close(); }
  // ---- Windows, libmpv-2.dll not loading and nothing to fetch (the shell's pack status unknown): nothing plays, said
  { const { ctx, p } = await ctxOf('en', 'missing');
    await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Harbour Lights S01E01' } })), `${base}/clip`);
    await p.waitForFunction(() => /mpv's files are missing/.test(document.body.textContent), null, { timeout: 15000 }).catch(() => undefined);
    const r = await p.evaluate(() => ({ player: !!document.querySelector('.kt-player'), video: !!document.querySelector('.kt-player video'), opens: window.__opens.length }));
    const ts = await toasts(p);
    ok('Windows, mpv not loading, nothing to fetch: nothing plays (never the web view), «mpv\'s files are missing» said', !r.player && !r.video && !r.opens && /mpv's files are missing/.test(ts), { r, ts });
    await shot(p, 'play-mpv-missing');
    ok('Windows, mpv missing: no page errors', !p.errs.length, p.errs); await ctx.close(); }

  // ---- mpv there with nothing set: mpv plays it
  { const { ctx, p } = await ctxOf('en', 'works');
    await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Harbour Lights S01E01' } })), `${base}/clip`);
    await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(600);
    const r = await p.evaluate(() => ({ mpv: !!document.querySelector('.kt-mpv-video'), opens: window.__opens.length }));
    ok('nothing set, mpv there: mpv plays it', r.mpv && r.opens === 1, r);
    ok('nothing set: no page errors', !p.errs.length, p.errs); await ctx.close(); }

  // ---- mpv there: headers and mpv.conf to the shell; mpv stops answering → software, then the web view
  { const { ctx, p } = await ctxOf('en', 'fails', {}, { mpvConf: 'deband=yes\nscripts=' });
    await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Harbour Lights S01E01', headers: { Referer: 'https://site.test/a,b', 'User-Agent': 'KT-Test' } } })), `${base}/clip`);
    await p.waitForFunction(() => window.__opens.length >= 1, null, { timeout: 15000 }).catch(() => undefined);
    const o1 = await p.evaluate(() => window.__opens[0]);
    ok('open: the headers as they are, not as an mpv option; the reader\'s mpv.conf lines as `extra`', !!o1 && o1.headers?.Referer === 'https://site.test/a,b' && o1.headers['User-Agent'] === 'KT-Test' && !('http-header-fields' in o1.options) && o1.extra === 'deband=yes\nscripts=', o1);
    await p.waitForFunction(() => !!document.querySelector('.kt-fail'), null, { timeout: 30000 }).catch(() => undefined); await p.waitForTimeout(500);
    const r = await p.evaluate(() => ({ fail: !!document.querySelector('.kt-fail'), video: !!document.querySelector('.kt-player video:not(.kt-mpv-video)'), opens: window.__opens.map((o) => o.options.hwdec) }));
    ok('mpv stops answering: tried again in software (hwdec=no), then the failure screen — never the web view', r.fail && !r.video && r.opens.length === 2 && r.opens[1] === 'no', r);
    ok('mpv fails: no page errors', !p.errs.length, p.errs); await ctx.close(); }

  // ---- mpv there and playing (M6): the stats panel from mpv's properties, chapter marks from mpv's list, the sound
  // choices as one af chain and the delay, the picture's look as mpv's properties, Space held → 2×.
  for (const lang of ['en', 'ar']) {
    const { ctx, p } = await ctxOf(lang, 'works', {}, { audioPreset: 'voice', normalize: true, balance: 20, audioDelay: 0.25, filterPreset: 'vivid' });
    await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Harbour Lights S01E01' } })), `${base}/clip`);
    await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(2500);
    const sets = () => p.evaluate(() => window.__sets);
    const s0 = await sets(); const last = (n) => [...s0].reverse().find((x) => x[0] === n)?.[1];
    ok(`mpv ${lang}: the sound preset, loudness and balance as one af chain; the delay as audio-delay`, /^lavfi=\[equalizer=f=300:t=q:w=1:g=-3,equalizer=f=2800:t=q:w=1:g=5,dynaudnorm=.*stereotools=balance_out=0\.2,alimiter=limit=0\.97\]$/.test(last('af') || '') && Number(last('audio-delay')) === 0.25, { af: last('af'), delay: last('audio-delay') });
    ok(`mpv ${lang}: the picture's look (Vivid) as mpv's own properties`, Number(last('saturation')) === 35 && Number(last('contrast')) === 12 && Number(last('sharpen')) === 0.25, { sat: last('saturation'), con: last('contrast'), sharpen: last('sharpen') });
    const marks = await p.evaluate(() => [...document.querySelectorAll('.kt-player .kt-chapter')].map((e) => e.style.insetInlineStart));
    ok(`mpv ${lang}: chapter marks on the seek bar from mpv's chapter list (no ffprobe for a stream)`, marks.length === 3 && marks[0] === '12.5%', marks);
    await p.mouse.move(640, 360); await p.keyboard.press('Control+KeyI'); await p.waitForSelector('.kt-player .kt-stats-row', { timeout: 5000 }).catch(() => undefined); await p.waitForTimeout(1300);
    const rows = await p.evaluate(() => [...document.querySelectorAll('.kt-player .kt-stats-row')].map((r) => r.textContent).join(' | '));
    ok(`mpv ${lang}: the stats panel shows mpv's numbers (engine, size, fps, codecs, decoder, bitrates, drops, cache)`, /mpv/.test(rows) && /1920×1080/.test(rows) && /23\.98 fps/.test(rows) && /h264/.test(rows) && /d3d11va/.test(rows) && /4\.82 Mbps/.test(rows) && /128 kbps/.test(rows) && /0 \/ 3/.test(rows) && /100%/.test(rows), rows);
    await shot(p, `mpv-stats-${lang}`);
    await p.keyboard.press('Control+KeyI'); await p.waitForTimeout(300);
    const n0 = (await sets()).length; await p.keyboard.down('Space'); await p.waitForTimeout(900); const held = (await sets()).slice(n0).filter((x) => x[0] === 'speed').map((x) => Number(x[1]));
    await p.keyboard.up('Space'); await p.waitForTimeout(400); const after = (await sets()).slice(n0).filter((x) => x[0] === 'speed').map((x) => Number(x[1]));
    ok(`mpv ${lang}: Space held → mpv's speed 2, let go → 1, still playing`, held.includes(2) && after[after.length - 1] === 1 && (await p.evaluate(() => window.__mpv.pause)) === 'no', { held, after });
    ok(`mpv ${lang}: no page errors`, !p.errs.length, p.errs); await ctx.close();
  }

  // ---- frames on mpv (M7): the frame strip steps through mpv's frames and saves through mpv; a frame with the
  // subtitles mpv draws (or none) is mpv's own screenshot; with a line the page draws, mpv's frame (mpvFrame) with the
  // line put on it here and saved; the Capture panel opens over mpv.
  for (const lang of ['en', 'ar']) {
    const { ctx, p } = await ctxOf(lang, 'works', {});
    await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Harbour Lights S01E01' } })), `${base}/clip`);
    await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(2000);
    await p.mouse.move(640, 360); await p.keyboard.press('Control+Shift+KeyF'); await p.waitForSelector('.kt-fstrip[data-strip="frames"]', { timeout: 5000 }).catch(() => undefined);
    const c0 = (await p.evaluate(() => window.__cmds.length));
    await p.click('.kt-fstrip[data-strip="frames"] [data-id="fwd"]'); await p.waitForTimeout(300); await p.click('.kt-fstrip[data-strip="frames"] [data-id="back"]'); await p.waitForTimeout(300);
    const steps = (await p.evaluate(() => window.__cmds)).slice(c0).map((a) => a[0]);
    ok(`frames ${lang}: the frame strip steps mpv a frame on and back (frame-step, frame-back-step), paused`, steps.includes('frame-step') && steps.includes('frame-back-step') && (await p.evaluate(() => window.__mpv.pause)) === 'yes', steps);
    await p.click('.kt-fstrip[data-strip="frames"] [data-id="shot"]'); await p.waitForTimeout(500);
    await shot(p, `mpv-framestrip-${lang}`);
    await p.keyboard.press('Shift+PrintScreen'); await p.waitForTimeout(500);
    const sv = await p.evaluate(() => ({ frames: window.__frames, saved: window.__saved, shots: window.__shots.length }));
    ok(`frames ${lang}: saved through mpv's frame (mpvFrame) into Screenshots/<Show> — the strip's camera and Shift+PrintScreen, no subtitle on`, sv.saved.length >= 2 && sv.shots === 0 && sv.frames.length >= 2 && sv.frames.every((x) => x.subs === false) && sv.saved.every((x) => x.dir === 'Screenshots/clip' && x.n > 50 && /^Harbour Lights S01E01 00\.0\d\.\d{3}\.png$/.test(x.name)), sv);
    const card = await p.evaluate(() => document.querySelector('.pcx-shot')?.textContent || ''); ok(`frames ${lang}: the card says where`, /clip/.test(card), card);
    await p.keyboard.press('Control+Shift+KeyT'); await p.waitForSelector('.kt-cap-panel, .cap-sheet', { timeout: 10000 }).catch(() => undefined); await p.waitForTimeout(800);
    const cap = await p.evaluate(() => { const b = document.querySelector('.kt-cap-panel') || document.querySelector('.cap-sheet'); if (!b) return { shown: false }; const r = b.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + 40); return { shown: getComputedStyle(b).visibility === 'visible' && r.width > 100 && !!top && b.contains(top), text: b.textContent.slice(0, 120) }; });
    ok(`capture ${lang}: the Capture panel opens over mpv, seen (not hidden with the rest of the app)`, cap.shown, cap);
    await shot(p, `mpv-capture-${lang}`);
    ok(`frames ${lang}: no page errors`, !p.errs.length, p.errs); await ctx.close();
  }
  // (A stream not on this machine: the frame is not drawn by ffmpeg from the file, which this stand-in has not.)
  { const { ctx, p } = await ctxOf('en', 'works', {}, { frameSubs: true });
    await p.evaluate(([u, s]) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Harbour Lights S01E01', subs: [s] } })), ['https://cdn.example/clip.mkv', `${base}/sub.srt`]);
    await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 }).catch(() => undefined); await p.waitForFunction(() => /A line the page draws/.test(document.querySelector('.kt-subs')?.textContent || ''), null, { timeout: 10000 }).catch(() => undefined);
    await p.waitForFunction(() => Number(window.__mpv['time-pos']) > 0.5, null, { timeout: 10000 }).catch(() => undefined);
    await p.mouse.move(640, 360); await p.keyboard.press('KeyS'); await p.waitForFunction(() => window.__saved.length > 0, null, { timeout: 8000 }).catch(() => undefined);
    const r = await p.evaluate(() => ({ frames: window.__frames, shots: window.__shots.length, saved: window.__saved }));
    ok('frames: with a line the page draws, mpv\'s frame (mpvFrame, no mpv subtitles) and the line drawn on it, saved as PNG — not mpv\'s own screenshot', r.frames.length === 1 && r.frames[0].subs === false && r.shots === 0 && r.saved.length === 1 && /\.png$/.test(r.saved[0].name), r);
    ok('frames: no page errors', !p.errs.length, p.errs); await ctx.close(); }

  // ---- streams (M8): a torrent watched while it comes, on mpv — its stream let go only once mpv has let go of it;
  // mpv with no first frame — tried again in software, then the web view's own player.
  { const task = { id: 't1', kind: 'torrent', name: 'Harbour Lights S01E02.mkv', source: { url: 'magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567' }, dir: '/videos', state: 'downloading', done: 50, total: 100, downSpeed: 1000, upSpeed: 0,
      files: [{ index: 0, path: 'Harbour Lights S01E02.mkv', size: 100, done: 50, priority: 1 }], addedAt: Date.now(), engine: 'aria2' };
    const { ctx, p } = await ctxOf('en', 'works', {}, {}, [task]);
    await p.waitForSelector('.task-card', { timeout: 15000 }).catch(() => undefined);
    await p.click('.task-card .task-main').catch(() => undefined); await p.waitForTimeout(600);
    await p.locator('button:has(svg)', { hasText: /^(Stream|Play|Ready to play)/ }).first().click({ timeout: 5000 }).catch(() => undefined); await p.waitForTimeout(400);
    if (await p.$('.ext-chooser [data-way="app"]')) await p.click('.ext-chooser [data-way="app"]');
    await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(1500);
    const opened = await p.evaluate(() => window.__opens.length);
    await p.click('.pcx-back').catch(() => undefined); await p.waitForTimeout(800);
    const order = await p.evaluate(() => window.__order);
    ok('torrent on mpv: played through its stream; on leaving, streamDone only after mpv let go (mpvClose first)', opened === 1 && order[0] === 'streamUrl' && order.includes('streamDone:t1') && order.indexOf('mpvClose') >= 0 && order.indexOf('mpvClose') < order.indexOf('streamDone:t1'), { opened, order });
    ok('torrent on mpv: no page errors', !p.errs.length, p.errs); await ctx.close(); }
  { const { ctx, p } = await ctxOf('en', 'noframe', {});
    await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Harbour Lights S01E01' } })), `${base}/clip`);
    await p.waitForFunction(() => !!document.querySelector('.kt-fail'), null, { timeout: 90000 }).catch(() => undefined); await p.waitForTimeout(500);
    const r = await p.evaluate(() => ({ fail: !!document.querySelector('.kt-fail'), video: !!document.querySelector('.kt-player video:not(.kt-mpv-video)'), hwdec: window.__opens.map((o) => o.options.hwdec) }));
    const ts = await toasts(p);
    ok('mpv with no first frame (sound and place moving, no picture): tried again in software (hwdec=no), then the failure screen — never the web view', r.fail && !r.video && r.hwdec.length === 2 && r.hwdec[0] !== 'no' && r.hwdec[1] === 'no', { r, ts });
    ok('no first frame: no page errors', !p.errs.length, p.errs); await ctx.close(); }

  // ---- Harbor's video rows (Windows): HDR to SDR (on), the panel, RTX Video HDR (locked while mapping) and Super
  // Resolution, the line-free mode (on); the open carries them as the shell's own fields; RTX's filter once loaded.
  for (const lang of ['en', 'ar']) {
    const { ctx, p } = await ctxOf(lang, 'works');
    await p.goto(`${base}/#/settings/player/decoding`); await p.waitForSelector('#player [data-dec="hdrToSdr"]', { timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(400);
    const r = await p.evaluate(() => { const q = (k) => document.querySelector(`#player .set-sub[data-sub="decoding"] .row[data-dec="${k}"]`); const sw = (k) => q(k)?.querySelector('input[role="switch"]');
      return { hdr: sw('hdrToSdr')?.checked, panel: q('displayPanel')?.textContent, rtxOff: sw('rtxHdr')?.checked === false && sw('rtxHdr')?.disabled === true, vsr: sw('rtxVsr')?.checked === false && !sw('rtxVsr')?.disabled, hdrDisp: sw('hdrDisplay')?.checked === false && sw('hdrDisplay')?.disabled === true, flip: sw('d3d11Flip')?.checked, rtl: getComputedStyle(q('hdrToSdr')).direction === 'rtl' }; });
    ok(`video rows ${lang}: HDR to SDR on, the panel Auto, RTX HDR off and locked while mapping, RTX VSR off, the display's HDR off and locked while mapping, line-free on`, r.hdr === true && /OLED|Auto|تلقائي/.test(r.panel || '') && r.rtxOff && r.vsr && r.hdrDisp && r.flip === true && r.rtl === (lang === 'ar'), r);
    await p.evaluate(() => document.querySelector('#player [data-dec="hdrToSdr"]')?.scrollIntoView({ block: 'center' })); await gapShot(p, `video-decoder-rows-${lang}`);
    ok(`video rows ${lang}: no page errors`, !p.errs.length, p.errs); await ctx.close();
  }
  { const { ctx, p } = await ctxOf('en', 'nopack');
    await p.goto(`${base}/#/settings/player/decoding`); await p.waitForSelector('#player [data-dec="hdrToSdr"]', { timeout: 15000 }).catch(() => undefined);
    const r = await p.evaluate(() => ['hdrToSdr', 'displayPanel', 'mpvQuality', 'toneMapping', 'sdrBoost', 'rtxHdr', 'rtxVsr', 'd3d11Flip', 'hdrDisplay'].map((k) => !!document.querySelector(`#player .row[data-dec="${k}"]`)));
    ok('video rows, not Windows: HDR to SDR, the panel, the quality, the curve, SDR boost (RTX, the flip mode and the display\'s HDR are Windows\'s)', JSON.stringify(r) === '[true,true,true,true,true,false,false,false,false]', r); await ctx.close(); }
  for (const [name, prefs, want] of [
    ['defaults', {}, { hdrToSdr: true, rtxHdr: false, rtxVsr: false, d3d11Flip: true, hdrDisplay: false, extra: undefined, vf: null }],
    ['OLED, RTX both, no mapping, the display\'s HDR', { hdrToSdr: false, displayPanel: 'oled', rtxHdr: true, rtxVsr: true, d3d11Flip: false, hdrDisplay: true }, { hdrToSdr: false, rtxHdr: true, rtxVsr: true, d3d11Flip: false, hdrDisplay: true, extra: undefined, vf: '@kt-rtx:d3d11vpp=nvidia-true-hdr:scale=2:scaling-mode=nvidia' }],
    ['Maximum quality, Hable, SDR boost', { mpvQuality: 'quality', toneMapping: 'hable', sdrBoost: true }, { hdrToSdr: true, rtxHdr: false, rtxVsr: false, d3d11Flip: true, extra: 'scale=ewa_lanczossharp\ncscale=ewa_lanczossharp\ndscale=mitchell\ndeband=yes\ndeband-iterations=2\ndither-depth=auto\ncorrect-downscaling=yes\nlinear-downscaling=yes\nsigmoid-upscaling=yes\nhdr-compute-peak=yes\ntone-mapping=hable\ninverse-tone-mapping=yes', vf: null }],
    ['OLED while mapping, RTX HDR and the display\'s HDR asked', { displayPanel: 'oled', rtxHdr: true, hdrDisplay: true, mpvConf: 'deband=yes' }, { hdrToSdr: true, rtxHdr: false, rtxVsr: false, d3d11Flip: true, hdrDisplay: false, extra: 'target-contrast=inf\ndeband=yes', vf: null }]]) {
    const { ctx, p } = await ctxOf('en', 'works', {}, prefs);
    await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Harbour Lights S01E01' } })), `${base}/clip`);
    await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(1500);
    const o = await p.evaluate(() => window.__opens[0]); const vf = await p.evaluate(() => window.__cmds.filter((a) => a[0] === 'vf' && a[1] === 'add').map((a) => a[2])[0] ?? null);
    const hint = await p.evaluate(() => window.__sets.filter((x) => x[0] === 'target-colorspace-hint-mode').map((x) => x[1]));
    ok(`open (${name}): the shell's HDR, RTX and flip fields; mpv.conf lines first; RTX filter once loaded`, !!o && o.hdrToSdr === want.hdrToSdr && o.rtxHdr === want.rtxHdr && o.rtxVsr === want.rtxVsr && o.d3d11Flip === want.d3d11Flip && (o.hdrDisplay === true) === (want.hdrDisplay ?? false) && o.extra === want.extra && vf === want.vf && (want.rtxHdr ? hint[0] === 'source' : !hint.length), { o: o && { ...o, url: undefined }, vf, hint });
    ok(`open (${name}): no page errors`, !p.errs.length, p.errs); await ctx.close();
  }

  // ---- Harbor's sound on mpv (Windows): the output device chosen in Settings → Sound, sent at open and checked against
  // mpv's list once loaded (gone: the system's); the output reloaded when the device list changes — the track put back,
  // and with loudness levelling an exact seek in place; mpv's ceiling 600 %.
  for (const lang of ['en', 'ar']) {
    const { ctx, p } = await ctxOf(lang, 'works');
    await p.goto(`${base}/#/settings/player/sound`); await p.waitForSelector('#player [data-pref="audioDevice"] .pick-btn', { timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(600);
    const r0 = await p.evaluate(() => { const row = document.querySelector('#player [data-pref="audioDevice"]'); return { text: row?.textContent, rtl: row ? getComputedStyle(row).direction === 'rtl' : null }; });
    await p.click('#player [data-pref="audioDevice"] .pick-btn'); await p.waitForTimeout(400);
    await p.evaluate(() => document.querySelector('#player [data-pref="audioDevice"]')?.scrollIntoView({ block: 'center' })); await gapShot(p, `audio-device-chooser-${lang}`);
    await p.locator('.sheet .dest-row, .sheet [role="option"], .sheet button', { hasText: 'Headphones (Bluetooth)' }).first().click(); await p.waitForTimeout(400);
    const kept = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player') || '{}').audioDevice);
    ok(`sound ${lang}: «Output device» lists the system default and mpv's outputs; the choice kept`, /LG TV|Bluetooth|افتراضي|System default/.test(r0.text || '') && kept === 'wasapi/{bt}' && r0.rtl === (lang === 'ar'), { r0, kept });
    ok(`sound ${lang}: no page errors`, !p.errs.length, p.errs); await ctx.close();
  }
  for (const [dev, want] of [['wasapi/{hdmi}', 'wasapi/{hdmi}'], ['wasapi/{gone}', 'auto']]) {
    const { ctx, p } = await ctxOf('en', 'works', {}, { audioDevice: dev, normalize: true });
    await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Harbour Lights S01E01' } })), `${base}/clip`);
    await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(1500);
    const o = await p.evaluate(() => window.__opens[0]); const devSet = await p.evaluate(() => window.__sets.filter((x) => x[0] === 'audio-device').map((x) => x[1]));
    ok(`device ${dev}: sent at open as an mpv.conf line; once loaded set to ${want}; volume-max 600`, o?.extra === `audio-device=${dev}` && devSet[devSet.length - 1] === want && o.options['volume-max'] === '600', { extra: o?.extra, devSet, vmax: o?.options['volume-max'] });
    if (want === 'auto') { ok('device gone: no page errors', !p.errs.length, p.errs); await ctx.close(); continue; }
    const c0 = await p.evaluate(() => window.__cmds.length);
    await p.evaluate(() => { window.__ev({ prop: 'audio-device-list', value: window.__mpv['audio-device-list'] }); window.__ev({ prop: 'audio-device-list', value: JSON.stringify([{ name: 'auto' }, { name: 'wasapi/{bt}' }]) }); });
    await p.waitForTimeout(1200);
    const after = await p.evaluate((c) => ({ cmds: window.__cmds.slice(c).map((a) => a.join(' ')), sets: window.__sets.slice(-6) }), c0);
    ok('device list changed: the output reloaded (ao-reload), the audio track put back, an exact seek in place for levelling', after.cmds.includes('ao-reload') && after.sets.some((x) => x[0] === 'aid' && x[1] === '1') && after.cmds.includes('seek 0 relative+exact') && after.cmds.indexOf('ao-reload') < after.cmds.indexOf('seek 0 relative+exact'), after);
    ok(`device ${dev}: no page errors`, !p.errs.length, p.errs); await ctx.close();
  }

  // ---- Harbor's shaders (Windows): the section under Video & decoder — the pack's line, Anime4K, the catalogue (hdr-toys
  // held off while HDR is mapped to SDR) —; every file the plan can name is one the shaders pack carries; the open carries
  // the chain in stage order (Anime4K first) from the pack's folder and the options hdr-toys needs.
  { const esb = require('esbuild'); const o = esb.buildSync({ entryPoints: [path.join(__dirname, '..', 'src/player/shaderCatalog.ts')], bundle: true, write: false, format: 'cjs', platform: 'node' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles[0].text)(mod, mod.exports, require); const C = mod.exports;
    const inPack = Object.keys(require('../desktop/shaders-pack.sha256.json')); const named = new Set();
    for (const m of C.ANIME4K_MODES) for (const tier of ['hq', 'fast']) C.anime4kFiles(m, tier).forEach((f) => named.add(f));
    for (const e of C.SHADER_CATALOG) [...e.files, ...(e.variants ?? []).flatMap((v) => v.files)].forEach((f) => named.add(f));
    const lost = [...named].filter((f) => !inPack.includes(f));
    ok(`shaders: every file Anime4K and the catalogue can name (${named.size}) is in the pinned pack (${inPack.length})`, !lost.length, lost); }
  for (const lang of ['en', 'ar']) {
    const { ctx, p } = await ctxOf(lang, 'works', { ktTestShaders: true });
    await p.goto(`${base}/#/settings/player/decoding`); await p.waitForSelector('#player .kt-shader-rows [data-shader="fsr"]', { timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(600);
    await p.click('#player [data-shader="anime4k"] input'); await p.waitForSelector('#player [data-shader="anime4kMode"]', { timeout: 5000 }).catch(() => undefined);
    await p.click('#player [data-shader="fsrcnnx"] input'); await p.waitForSelector('#player [data-shader="fsrcnnx:variant"]', { timeout: 5000 }).catch(() => undefined); await p.waitForTimeout(500);
    const r = await p.evaluate(() => { const sec = document.querySelector('#player .kt-shader-rows'); const q = (k) => sec?.querySelector(`[data-shader="${k}"]`); const boxes = [...(sec?.querySelectorAll('input[type=checkbox]') ?? [])];
      return { n: sec?.querySelectorAll('[data-shader]').length, pack: sec?.querySelector('.kt-shader-pack')?.dataset.state, hdrLocked: q('hdr-toys')?.querySelector('input')?.disabled, mode: !!q('anime4kMode'), variant: !!q('fsrcnnx:variant'), notSwitch: boxes.filter((b) => b.getAttribute('role') !== 'switch').length, rtl: sec ? getComputedStyle(sec).direction === 'rtl' : null, kept: JSON.parse(localStorage.getItem('kt.player') || '{}') }; });
    ok(`shaders ${lang}: the pack ready, Anime4K and its rows, the catalogue with FSRCNNX's variant, hdr-toys held off while mapping; switches only`, r.pack === 'ready' && r.mode && r.variant && r.hdrLocked === true && r.n >= 16 && !r.notSwitch && r.kept.anime4k === true && r.kept.shaders?.fsrcnnx?.on === true && r.rtl === (lang === 'ar'), { ...r, kept: { a: r.kept.anime4k, s: r.kept.shaders } });
    await p.evaluate(() => document.querySelector('#player .kt-shader-rows')?.scrollIntoView({ block: 'start' })); await gapShot(p, `shaders-chooser-${lang}`);
    ok(`shaders ${lang}: no page errors`, !p.errs.length, p.errs); await ctx.close();
  }
  { const { ctx, p } = await ctxOf('en', 'works', { ktTestShaders: true }, { anime4k: true, anime4kAnimeOnly: false, anime4kTier: 'fast', shaders: { krig: { on: true }, fsr: { on: true }, 'hdr-toys': { on: true }, nnedi3: { on: true, variant: 'nns64' } }, hdrToSdr: false });
    await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Harbour Lights S01E01' } })), `${base}/clip`);
    await p.waitForFunction(() => window.__opens.length >= 1, null, { timeout: 15000 }).catch(() => undefined);
    const o = await p.evaluate(() => window.__opens[0]); const names = (o?.shaders ?? []).map((x) => x.split('/').pop());
    ok('open with shaders: Anime4K (fast, mode A) first, then by stage — FSR, NNEDI3 64, KrigBilateral, hdr-toys —, from the pack\'s folder; hdr-toys\' options', names.join(',') === 'Anime4K_Clamp_Highlights.glsl,Anime4K_Restore_CNN_M.glsl,Anime4K_Upscale_CNN_x2_M.glsl,Anime4K_AutoDownscalePre_x2.glsl,Anime4K_AutoDownscalePre_x4.glsl,Anime4K_Upscale_CNN_x2_M.glsl,NVScaler.glsl'.replace('NVScaler.glsl', 'FSR.glsl,nnedi3-nns64-win8x4.hook,KrigBilateral.glsl,clip_both.glsl,pq_inv.glsl,astra.glsl,bottosson.glsl,bt1886.glsl') && o.shaders.every((x) => x.startsWith('C:/kt/packs/shaders/')) && /tone-mapping=clip/.test(o.extra || '') && /target-trc=pq/.test(o.extra || ''), { names, extra: o?.extra });
    ok('open with shaders: no page errors', !p.errs.length, p.errs); await ctx.close(); }

  // ---- The rest of Harbor's rows: the compatible renderer, motion interpolation, Less bass, the playback cache folder,
  // mpv.conf's risky keys said under its box.
  { const { ctx, p } = await ctxOf('en', 'works', {}, { pcRenderer: 'gpu', motionInterp: true, audioPreset: 'lessBass', mpvCacheDir: 'D:\\cache', mpvConf: 'scripts=x.lua\nbad line here' });
    await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Harbour Lights S01E01' } })), `${base}/clip`);
    await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(1500);
    const o = await p.evaluate(() => window.__opens[0]); const af = await p.evaluate(() => [...window.__sets].reverse().find((x) => x[0] === 'af')?.[1]);
    ok('open: the compatible renderer (vo=gpu), motion interpolation lines, the cache folder; Less bass as a −8 dB low shelf', o?.options.vo === 'gpu' && /video-sync=display-resample\ninterpolation=yes\ntscale=oversample/.test(o.extra || '') && o.cacheDir === 'D:\\cache' && /bass=g=-8:f=110/.test(af || ''), { vo: o?.options.vo, extra: o?.extra, cache: o?.cacheDir, af });
    await ctx.close(); }
  { const { ctx, p } = await ctxOf('en', 'works', {}, { mpvConf: 'scripts=x.lua\nbad line here' });
    await p.goto(`${base}/#/settings/player/decoding`); await p.waitForTimeout(1500);
    const w = await p.evaluate(() => [...document.querySelectorAll('.kt-conf-warn')].filter((x) => !x.hidden).map((x) => x.textContent).join(' | '));
    const r = await p.evaluate(() => ({ renderer: document.querySelector('#player .row[data-dec="pcRenderer"]')?.textContent, interp: !!document.querySelector('#player .row[data-dec="motionInterp"] input[role="switch"]'), gpuNext: !!document.querySelector('#player .row[data-dec="gpuNext"]') }));
    ok('settings: the renderer choice (GPU next / compatibility) replaces «newer renderer» on a computer; Motion interpolation a switch', /GPU next/.test(r.renderer || '') && r.interp && !r.gpuNext, r);
    ok('mpv.conf: «scripts» named as risky, the unreadable line counted', /scripts/.test(w) && /1 line/.test(w), w);
    await ctx.close(); }

  // ---- picture in picture (Windows): the player's control moves mpv's picture into the shell's floating window (the
  // picture's size sent), the player shows a card where it was and stays opaque; «Bring it back here» moves it back
  // (the main window not raised) and the page's rectangle is sent again.
  for (const lang of ['en', 'ar']) {
    const { ctx, p } = await ctxOf(lang, 'works');
    await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Harbour Lights S01E01' } })), `${base}/clip`);
    await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(1500);
    await p.mouse.move(640, 300); await p.waitForTimeout(200);
    const btn = await p.$('.kt-player [data-ctl="pip"]:not([hidden])'); const viaBar = !!btn && (await btn.isVisible());
    if (viaBar) await btn.click(); else await p.keyboard.press('u');
    await p.waitForSelector('.kt-pipnote', { timeout: 5000 }).catch(() => undefined); await p.waitForTimeout(300);
    const r = await p.evaluate(() => { const n = document.querySelector('.kt-pipnote'); return { calls: JSON.parse(JSON.stringify(window.__pip)), pip: document.querySelector('.kt-player')?.classList.contains('kt-pip'), away: document.documentElement.classList.contains('kt-mpv-away'), note: n?.textContent, rtl: n ? getComputedStyle(n).direction === 'rtl' : null,
      bg: getComputedStyle(document.querySelector('.kt-player')).backgroundColor, cols: n ? [n, ...n.querySelectorAll('*')].flatMap((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor]) : [] }; });
    ok(`pip ${lang}: the player's control (on the bar: ${viaBar}) asks the shell with the picture's size; a card where the picture was, the player opaque; ${lang === 'ar' ? 'right to left' : 'left to right'}; nothing yellow, amber or orange`,
      r.calls.length === 1 && r.calls[0][0] === 'enter' && r.calls[0][1].w === 1920 && r.calls[0][1].h === 1080 && r.pip && r.away && (lang === 'ar' ? /المشغّل العائم/ : /floating player/).test(r.note || '') && r.rtl === (lang === 'ar') && r.bg === 'rgb(0, 0, 0)' && !r.cols.filter(warm).length, { ...r, cols: r.cols.filter(warm) });
    await shot(p, `pip-main-${lang}`);
    const n0 = await p.evaluate(() => window.__rects.length);
    await p.click('.kt-pipnote [data-act="pip-back"]'); await p.waitForTimeout(900);
    const r2 = await p.evaluate(() => ({ calls: JSON.parse(JSON.stringify(window.__pip)), note: !!document.querySelector('.kt-pipnote'), pip: document.querySelector('.kt-player')?.classList.contains('kt-pip'), away: document.documentElement.classList.contains('kt-mpv-away'), rects: window.__rects.length }));
    ok(`pip ${lang}: «Bring it back here» → back in the player (the main window not raised), the card gone, the rectangle sent again`, r2.calls.length === 2 && r2.calls[1][0] === 'exit' && r2.calls[1][1].show === false && !r2.note && !r2.pip && !r2.away && r2.rects > n0, { ...r2, n0 });
    ok(`pip ${lang}: no page errors`, !p.errs.length, p.errs); await ctx.close();
  }
  // ---- the floating window's own page (#/mpvpip): the same mpv's state read and heard; its controls speak to mpv and to
  // the shell; laid out left to right in every language, its labels in the reader's.
  for (const lang of ['en', 'ar']) {
    const { ctx, p } = await ctxOf(lang, 'works');
    await p.setViewportSize({ width: 480, height: 270 });
    await p.goto(`${base}/?pip#/mpvpip`); await p.waitForSelector('.kt-vp', { timeout: 15000 }).catch(() => undefined);
    await p.evaluate(() => { Object.assign(window.__mpv, { 'media-title': 'Harbour Lights S01E01', volume: '80', mute: 'no', 'time-pos': '754', pause: 'yes', duration: '1440' }); window.__ev({ event: 'loaded' });
      const u = document.createElement('div'); u.style.cssText = 'position:fixed;inset:0;z-index:-1;background:linear-gradient(135deg,#1d3557,#2a9d8f 55%,#264653)'; document.body.prepend(u); });
    await p.mouse.move(240, 140); await p.waitForTimeout(500);
    const lab = (sel) => `document.querySelector('${sel}')?.getAttribute('aria-label')`;
    const r = await p.evaluate(`({ dir: getComputedStyle(document.querySelector('.kt-vp')).direction, awake: document.querySelector('.kt-vp').hasAttribute('data-awake'), title: document.querySelector('.kt-vp-title')?.textContent, time: document.querySelector('.kt-vp-time')?.textContent,
      back: ${lab('.kt-vp-back')}, close: ${lab('.kt-vp-close')}, play: ${lab('.kt-vp-play')}, rew: ${lab('.kt-vp-rew')}, full: ${lab('.kt-vp-full')}, vol: document.querySelector('.kt-vp-vol')?.value, seek: document.querySelector('.kt-vp-seek')?.value,
      bg: getComputedStyle(document.body).backgroundColor, cols: [...document.querySelectorAll('.kt-vp *')].flatMap((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor]) })`);
    const want = lang === 'ar' ? { back: 'العودة إلى التطبيق', play: 'تشغيل' } : { back: 'Back to the app', play: 'Play' };
    ok(`pip window ${lang}: left to right, the title and the place read from mpv, the controls shown, labels in ${lang}; the page see-through; nothing yellow, amber or orange`,
      r.dir === 'ltr' && r.awake && r.title === 'Harbour Lights S01E01' && /12:34|١٢:٣٤/.test(r.time || '') && r.back === want.back && (lang === 'en' ? r.play === 'Play' : !!r.play && r.play !== 'Play') && r.vol === '80' && r.seek === '754' && r.bg === 'rgba(0, 0, 0, 0)' && !r.cols.filter(warm).length, { ...r, cols: r.cols.filter(warm) });
    await shot(p, `pip-window-${lang}`);
    await p.click('.kt-vp-play'); await p.click('.kt-vp-rew'); await p.click('.kt-vp-mute'); await p.keyboard.press('f'); await p.waitForTimeout(300);
    await p.click('.kt-vp-back'); await p.waitForTimeout(300);
    const c = await p.evaluate(() => ({ sets: window.__sets, cmds: window.__cmds, pip: window.__pip }));
    ok(`pip window ${lang}: play, 10 s back, mute go to mpv; F is full screen; «Back to the app» asks the shell with the main window raised`,
      c.sets.some((x) => x[0] === 'pause' && x[1] === 'no') && c.cmds.some((a) => a[0] === 'seek' && a[1] === '-10' && a[2] === 'relative') && c.sets.some((x) => x[0] === 'mute' && x[1] === 'yes') && c.pip.some((x) => x[0] === 'full') && c.pip.some((x) => x[0] === 'exit' && x[1].show === true), c);
    await p.click('.kt-vp-close'); await p.waitForTimeout(300);
    const c2 = await p.evaluate(() => ({ sets: window.__sets.slice(-2), pip: window.__pip.slice(-1) }));
    ok(`pip window ${lang}: its close pauses and moves the picture back without raising the main window`, c2.sets.some((x) => x[0] === 'pause' && x[1] === 'yes') && c2.pip[0][0] === 'exit' && c2.pip[0][1].show === false, c2);
    ok(`pip window ${lang}: no page errors`, !p.errs.length, p.errs); await ctx.close();
  }

  // ---- the separate window (Windows): Settings → Video & decoder's «Play in a separate window» (a switch) and, while
  // on, its «Screen» (Automatic, or a screen by name, size and scaling, the primary marked; one kept but gone said so).
  const TV = 'MONITOR\\GSM7706\\{2}';
  for (const lang of ['en', 'ar']) {
    const { ctx, p } = await ctxOf(lang, 'works', {}, { mpvSeparate: true, mpvMonitor: TV });
    await p.goto(`${base}/#/settings/player/decoding`); await p.waitForSelector('#player .row[data-dec="mpvMonitor"]', { timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(800);
    await p.evaluate(() => document.querySelector('#player .row[data-dec="mpvSeparate"]')?.scrollIntoView({ block: 'center' })); await p.waitForTimeout(300);
    const r = await p.evaluate(() => { const q = (k) => document.querySelector(`#player .row[data-dec="${k}"]`); const sw = q('mpvSeparate')?.querySelector('input'); const m = q('mpvMonitor');
      return { role: sw?.getAttribute('role'), on: sw?.checked, label: m?.querySelector('.pick-label')?.textContent, rtl: m ? getComputedStyle(m).direction === 'rtl' : null, text: (q('mpvSeparate')?.textContent ?? '') + (m?.textContent ?? ''),
        cols: [q('mpvSeparate'), m].filter(Boolean).flatMap((e) => [e, ...e.querySelectorAll('*')]).flatMap((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor]) }; });
    ok(`separate ${lang}: a switch, on; its screen shown by name, size and scaling; ${lang === 'ar' ? 'right to left' : 'left to right'}; nothing yellow, amber or orange`,
      r.role === 'switch' && r.on === true && r.label === 'LG TV SSCR2 · 1920 × 1080 · 100 %' && r.rtl === (lang === 'ar') && (lang === 'ar' ? /نافذة منفصلة/ : /separate window/).test(r.text) && !r.cols.filter(warm).length, { ...r, cols: r.cols.filter(warm) });
    await shot(p, `separate-rows-${lang}`);
    await p.click('#player .row[data-dec="mpvMonitor"] .pick-btn'); await p.waitForTimeout(700);
    const opts = await p.evaluate(() => [...document.querySelectorAll('.sheet .dest-row')].map((b) => b.textContent.trim()));
    ok(`separate ${lang}: the screens offered — Automatic, the 4K one at 150 % marked main, the TV`, opts.some((x) => (lang === 'ar' ? /تلقائي/ : /Automatic/).test(x)) && opts.some((x) => /DELL U2723QE · 3840 × 2160 · 150 % · (main|الرئيسية)/.test(x)) && opts.some((x) => /LG TV SSCR2/.test(x)), opts);
    await shot(p, `separate-screen-picker-${lang}`);
    await p.keyboard.press('Escape'); await p.waitForTimeout(400);
    await p.click('#player .row[data-dec="mpvSeparate"] input[role="switch"]'); await p.waitForTimeout(500);
    const off = await p.evaluate(() => ({ monitor: !!document.querySelector('#player .row[data-dec="mpvMonitor"]'), stored: JSON.parse(localStorage.getItem('kt.player') || '{}').mpvSeparate }));
    ok(`separate ${lang}: switched off, the screen row goes`, !off.monitor && off.stored === false, off);
    ok(`separate ${lang}: no page errors`, !p.errs.length, p.errs); await ctx.close();
  }
  { const { ctx, p } = await ctxOf('en', 'works', {}, { mpvSeparate: true, mpvMonitor: 'MONITOR\\GONE\\{9}' });
    await p.goto(`${base}/#/settings/player/decoding`); await p.waitForSelector('#player .row[data-dec="mpvMonitor"]', { timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(800);
    const l = await p.evaluate(() => document.querySelector('#player .row[data-dec="mpvMonitor"] .pick-label')?.textContent);
    ok('separate: a screen kept but not connected is said so', /Not connected/.test(l || ''), l); await ctx.close(); }
  { const { ctx, p } = await ctxOf('en', 'nopack', {}, { mpvSeparate: true });
    await p.goto(`${base}/#/settings/player/decoding`); await p.waitForSelector('#player [data-dec="hdrToSdr"]', { timeout: 15000 }).catch(() => undefined);
    const r = await p.evaluate(() => ['mpvSeparate', 'mpvMonitor'].map((k) => !!document.querySelector(`#player .row[data-dec="${k}"]`)));
    ok('separate, not Windows: no such rows', JSON.stringify(r) === '[false,false]', r); await ctx.close(); }
  // ---- playing in the separate window: the open carries it and its screen; the page stays opaque and sends no
  // rectangle; the player is the remote — its controls stay, a card names the window and brings it to the front, no
  // picture in picture —; that window's Escape (the shell's { event: 'window', closed }) closes the player.
  for (const lang of ['en', 'ar']) {
    const { ctx, p } = await ctxOf(lang, 'works', {}, { mpvSeparate: true, mpvMonitor: TV });
    await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Harbour Lights S01E01' } })), `${base}/clip`);
    await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(800);
    await p.mouse.move(640, 300); await p.waitForTimeout(4500);
    const r = await p.evaluate(() => { const n = document.querySelector('.kt-sepnote'); const pipB = document.querySelector('.kt-player [data-ctl="pip"]'); return { o: window.__opens[0] && { separate: window.__opens[0].separate, monitor: window.__opens[0].monitor }, on: document.documentElement.classList.contains('kt-mpv-on'), rects: window.__rects.length,
      note: n?.textContent, rtl: n ? getComputedStyle(n).direction === 'rtl' : null, hidden: document.querySelector('.kt-player')?.classList.contains('hide-ui'), pip: !!pipB && pipB.offsetParent !== null && !pipB.hidden, sep: document.querySelector('.kt-player')?.classList.contains('kt-separate'),
      cols: n ? [n, ...n.querySelectorAll('*')].flatMap((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor]) : [] }; });
    ok(`separate play ${lang}: the open asks for mpv's own window on the TV; the page opaque, no rectangle sent; the card; the controls stay while it plays; no picture in picture; nothing yellow, amber or orange`,
      r.o?.separate === true && r.o?.monitor === TV && !r.on && r.rects === 0 && (lang === 'ar' ? /نافذة منفصلة/ : /separate window/).test(r.note || '') && r.rtl === (lang === 'ar') && r.hidden === false && !r.pip && r.sep && !r.cols.filter(warm).length, { ...r, cols: r.cols.filter(warm) });
    await shot(p, `separate-player-${lang}`);
    await p.click('.kt-sepnote [data-act="window-front"]'); await p.waitForTimeout(300);
    const f = await p.evaluate(() => window.__front || 0);
    await p.evaluate(() => window.__ev({ event: 'window', closed: true })); await p.waitForTimeout(1500);
    const g = await p.evaluate(() => ({ player: !!document.querySelector('.kt-player'), closed: window.__closed || 0 }));
    ok(`separate play ${lang}: «Show that window» asks the shell; that window's Escape closes the player and mpv`, f === 1 && !g.player && g.closed >= 1, { f, g });
    ok(`separate play ${lang}: no page errors`, !p.errs.length, p.errs); await ctx.close();
  }

  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
