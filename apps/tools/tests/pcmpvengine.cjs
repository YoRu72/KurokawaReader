// node tests/pcmpvengine.cjs [--shots <dir>] — a computer's playback engine (M4), with fakes only (the desktop bridge a
// stand-in whose mpv is there or not, and whose mpv can fail):
//   · Settings → Player → Video & decoder (en, ar): «Playback engine» first — In-app (HTML5) by default, mpv chosen
//     from its sheet and kept (settings.pcEngine); every on/off a switch; nothing yellow, amber or orange; Arabic right
//     to left; mpv chosen where libmpv-2.dll did not load: the message, with the shell's reason;
//   · playing with mpv chosen but not there: a toast says so and the web view's own player plays it;
//   · playing with mpv there: the source's headers reach the shell as they are (not as an mpv option) with the reader's
//     mpv.conf lines (`extra`); mpv stopping («persistent-event-errors») is recovery's — a retry in software, then the
//     web view's own player.
//   · playing with mpv there (en, ar): the sound choices as one af chain and the delay, the picture's look as mpv's
//     properties, chapter marks from mpv's chapter list, the stats panel from mpv's properties, Space held → 2×.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist'); const CLIP = path.join(__dirname, 'fixtures', 'clip-320x180.webm');
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })();
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 240000).unref();
const shot = async (p, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await p.waitForTimeout(400); await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };
/** A colour in the yellow-to-orange band (hue 20–65°, saturated enough to read as such). */
const warm = (c) => { const m = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/.exec(c); if (!m || m[4] === '0') return false; const [r, g, b] = [m[1], m[2], m[3]].map(Number); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx - mn < 60) return false;
  const hh = mx === r ? ((g - b) / (mx - mn)) * 60 : mx === g ? (2 + (b - r) / (mx - mn)) * 60 : (4 + (r - g) / (mx - mn)) * 60; const hue = (hh + 360) % 360; return hue >= 20 && hue <= 65; };

(async () => {
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    const f = p === '/clip' ? CLIP : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webm': 'video/webm', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream';
    const size = fs.statSync(f).size; const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    if (m && /^video/.test(type)) { const a = Number(m[1]); const b = m[2] ? Number(m[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
    res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
  }).listen(0); const base = `http://127.0.0.1:${web.address().port}`;
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  /** `mpv`: 'missing' (libmpv-2.dll not found) or 'fails' (opens, then stops answering). */
  const ctxOf = async (lang, mpv, settings = {}, prefs = {}) => {
    const ctx = await br.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2, colorScheme: 'dark' });
    await ctx.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.fulfill({ status: 404, body: '' })));
    await ctx.addInitScript(([lang, mpv, settings, prefs]) => {
      if (!localStorage.getItem('seeded')) { localStorage.setItem('seeded', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang, uiMode: 'dark', playerPauseOverlay: false, ...settings })); localStorage.setItem('kt.player', JSON.stringify(prefs)); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); }
      const any = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : async () => undefined) });
      window.__opens = []; let cb = null;
      window.kurokawaTools = any({ platform: 'desktop', available: true, os: 'windows', list: async () => [], onTasks: (c) => { c([]); return () => {}; }, on: () => () => {}, defaultDir: async () => '/d',
        mpvAvailable: async () => (mpv === 'missing' ? { available: false, reason: 'libmpv-2.dll not found' } : { available: true, path: 'C:/kt/libmpv-2.dll' }),
        onMpv: (c) => { cb = c; return () => { cb = null; }; },
        mpvOpen: async (o) => { window.__opens.push(o); if (mpv === 'works') { window.__playMpv(); return; } setTimeout(() => cb && cb({ error: 'persistent-event-errors' }), 300); },
        mpvGet: async (o) => ({ value: mpv === 'works' && o.name in window.__mpv ? window.__mpv[o.name] : null }), writeTempBytes: async (o) => `/tmp/kurokawa-clip/${o.sub}/${o.name}`,
        ...(mpv === 'works' ? {
          mpvSet: async (o) => { window.__sets.push([o.name, o.value]); window.__mpv[o.name] = o.value; if (['speed', 'volume'].includes(o.name)) window.__ev({ prop: o.name, value: Number(o.value) }); if (['pause', 'mute'].includes(o.name)) window.__ev({ prop: o.name, value: o.value === 'yes' }); },
          mpvCommand: async (o) => { window.__cmds.push(o.args); if (o.args[0] === 'seek') { window.__mpv['time-pos'] = o.args[1]; window.__ev({ prop: 'time-pos', value: Number(o.args[1]) }); window.__ev({ event: 'restart' }); } },
          mpvShot: async (o) => { window.__shots.push(o); return { name: o.name, path: 'C:/Users/u/Pictures/Kurokawa/' + o.name, mime: 'image/png' }; },
          mpvClose: async () => { window.__closed = (window.__closed || 0) + 1; clearInterval(window.__tick); },
        } : {}) });
      // ('works': mpv as it answers — the file loaded, the picture's size, the tracks, the chapters, the place moving;
      // the stats panel's numbers as mpv's properties.)
      window.__sets = []; window.__cmds = []; window.__shots = [];
      window.__ev = (e) => cb && cb(e);
      window.__mpv = { duration: '96.000000', 'time-pos': '0.000000', pause: 'no', 'video-params/w': '1920', 'video-params/h': '1080', 'video-codec': 'h264 (H.264 / AVC / MPEG-4 AVC / MPEG-4 part 10)', 'audio-codec-name': 'aac',
        'hwdec-current': 'd3d11va', 'video-bitrate': '4815000', 'audio-bitrate': '128000', 'decoder-frame-drop-count': '0', 'frame-drop-count': '3', 'estimated-vf-fps': '23.976', 'container-fps': '23.976', 'cache-buffering-state': '100',
        'chapter-list': JSON.stringify([{ title: 'Intro', time: 0 }, { title: 'Opening', time: 12 }, { title: 'Episode', time: 40 }, { title: 'Ending', time: 80 }]),
        'track-list': JSON.stringify([{ id: 1, type: 'video', codec: 'h264', selected: true }, { id: 1, type: 'audio', codec: 'aac', lang: 'jpn', selected: true, 'demux-channel-count': 2 }]) };
      window.__playMpv = () => setTimeout(() => {
        for (const k of ['duration', 'video-params/w', 'video-params/h']) window.__ev({ prop: k, value: Number(window.__mpv[k]) });
        window.__ev({ prop: 'track-list', value: window.__mpv['track-list'] }); window.__ev({ prop: 'pause', value: false }); window.__ev({ event: 'loaded' });
        clearInterval(window.__tick); window.__tick = setInterval(() => { if (window.__mpv.pause === 'yes') return; const tp = Number(window.__mpv['time-pos']) + 0.25 * Number(window.__mpv.speed || 1); window.__mpv['time-pos'] = String(tp); window.__ev({ prop: 'time-pos', value: tp }); }, 250);
      }, 200);
    }, [lang, mpv, settings, prefs]);
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
    await p.goto(`${base}/#/`); await p.waitForTimeout(800);
    return { ctx, p };
  };
  const toasts = (p) => p.evaluate(() => [...document.querySelectorAll('.toast, [role="status"]')].map((e) => e.textContent).join(' | '));

  // ---- Settings → Player → Video & decoder
  for (const lang of ['en', 'ar']) {
    const { ctx, p } = await ctxOf(lang, 'missing');
    await p.goto(`${base}/#/settings/player/decoding`); await p.waitForSelector('#player .set-sub[data-sub="decoding"] .kt-pc-engine', { timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(500);
    const r = await p.evaluate(() => { const sec = document.querySelector('#player .set-sub[data-sub="decoding"]'); const row = sec?.querySelector('.kt-pc-engine'); const rows = [...sec.querySelectorAll('.row')];
      const boxes = [...sec.querySelectorAll('input[type=checkbox]')]; const cols = [...sec.querySelectorAll('*')].flatMap((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor]);
      return { shown: !!row && !sec.hidden, first: rows[0] === row, label: row?.textContent, notSwitch: boxes.filter((i) => i.getAttribute('role') !== 'switch').length, cols, rtl: getComputedStyle(sec).direction === 'rtl', warn: !sec.querySelector('.kt-pc-engine-missing')?.hidden }; });
    ok(`settings ${lang}: «Playback engine» first in Video & decoder, In-app (HTML5) by default, no message while it is chosen`, r.shown && r.first && /HTML5/.test(r.label) && !r.warn, r);
    ok(`settings ${lang}: every on/off a switch; nothing yellow, amber or orange; ${lang === 'ar' ? 'right to left' : 'left to right'}`, !r.notSwitch && !r.cols.filter(warm).length && r.rtl === (lang === 'ar'), { ...r, cols: r.cols.filter(warm) });
    await shot(p, `settings-engine-${lang}`);
    await p.click('#player .kt-pc-engine .pick-btn'); await p.waitForTimeout(300);
    await p.locator('.sheet .dest-row, .sheet [role="option"], .sheet button', { hasText: /^mpv$/ }).first().click(); await p.waitForTimeout(800);
    const after = await p.evaluate(() => { const w = document.querySelector('#player .kt-pc-engine-missing'); return { kept: JSON.parse(localStorage.getItem('kt.settings')).pcEngine, label: document.querySelector('#player .kt-pc-engine')?.textContent, warn: w && !w.hidden ? w.textContent : null }; });
    ok(`settings ${lang}: mpv chosen and kept; libmpv-2.dll missing: the message with the shell's reason`, after.kept === 'mpv' && /mpv/.test(after.label) && !!after.warn && /libmpv-2\.dll not found/.test(after.warn), after);
    await shot(p, `settings-engine-missing-${lang}`);
    ok(`settings ${lang}: no page errors`, !p.errs.length, p.errs); await ctx.close();
  }

  // ---- mpv chosen, not there: the web view's own player, said once
  { const { ctx, p } = await ctxOf('en', 'missing', { pcEngine: 'mpv' });
    await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Harbour Lights S01E01' } })), `${base}/clip`);
    await p.waitForSelector('.kt-player video', { timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(600);
    const r = await p.evaluate(() => ({ video: !!document.querySelector('.kt-player video'), mpv: !!document.querySelector('.kt-mpv-video'), opens: window.__opens.length }));
    const ts = await toasts(p);
    ok('mpv missing: the web view\'s own player plays it, mpv never asked to open; a toast says so', r.video && !r.mpv && !r.opens && /mpv isn't available/.test(ts), { r, ts });
    await shot(p, 'play-mpv-missing');
    ok('mpv missing: no page errors', !p.errs.length, p.errs); await ctx.close(); }

  // ---- mpv there: headers and mpv.conf to the shell; mpv stops answering → software, then the web view
  { const { ctx, p } = await ctxOf('en', 'fails', { pcEngine: 'mpv' }, { mpvConf: 'deband=yes\nscripts=' });
    await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Harbour Lights S01E01', headers: { Referer: 'https://site.test/a,b', 'User-Agent': 'KT-Test' } } })), `${base}/clip`);
    await p.waitForFunction(() => window.__opens.length >= 1, null, { timeout: 15000 }).catch(() => undefined);
    const o1 = await p.evaluate(() => window.__opens[0]);
    ok('open: the headers as they are, not as an mpv option; the reader\'s mpv.conf lines as `extra`', !!o1 && o1.headers?.Referer === 'https://site.test/a,b' && o1.headers['User-Agent'] === 'KT-Test' && !('http-header-fields' in o1.options) && o1.extra === 'deband=yes\nscripts=', o1);
    await p.waitForFunction(() => !!document.querySelector('.kt-player video'), null, { timeout: 20000 }).catch(() => undefined); await p.waitForTimeout(500);
    const r = await p.evaluate(() => ({ video: !!document.querySelector('.kt-player video'), mpv: !!document.querySelector('.kt-mpv-video'), opens: window.__opens.map((o) => o.options.hwdec) }));
    ok('mpv stops answering: tried again in software (hwdec=no), then the web view\'s own player', r.video && !r.mpv && r.opens.length === 2 && r.opens[1] === 'no', r);
    ok('mpv fails: no page errors', !p.errs.length, p.errs); await ctx.close(); }

  // ---- mpv there and playing (M6): the stats panel from mpv's properties, chapter marks from mpv's list, the sound
  // choices as one af chain and the delay, the picture's look as mpv's properties, Space held → 2×.
  for (const lang of ['en', 'ar']) {
    const { ctx, p } = await ctxOf(lang, 'works', { pcEngine: 'mpv' }, { audioPreset: 'voice', normalize: true, balance: 20, audioDelay: 0.25, filterPreset: 'vivid' });
    await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Harbour Lights S01E01' } })), `${base}/clip`);
    await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(2500);
    const sets = () => p.evaluate(() => window.__sets);
    const s0 = await sets(); const last = (n) => [...s0].reverse().find((x) => x[0] === n)?.[1];
    ok(`mpv ${lang}: the sound preset, loudness and balance as one af chain; the delay as audio-delay`, /^lavfi=\[highpass=f=100,.*acompressor=.*dynaudnorm=.*stereotools=balance_out=0\.2,alimiter=limit=0\.97\]$/.test(last('af') || '') && Number(last('audio-delay')) === 0.25, { af: last('af'), delay: last('audio-delay') });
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

  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
