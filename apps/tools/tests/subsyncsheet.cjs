// «Sync to speech» in the player's subtitles sheet (src/player/subtitles.ts speechRow, subsyncRun.ts, subsync.ts) on a
// stubbed phone (the in-app mpv, the file's own subtitle), and «Auto sync» in a computer's subtitle panel (the page's
// own <video>, a subtitle beside the file: the verdict, «Looks right / Still off», Undo, the stepper), English and Arabic. ffmpeg is stubbed: the sound of the stretch it is asked for is made by
// this test (made-up speech: bursts of voice-band noise) and the subtitle is that speech moved by +0.84 s. The states:
// working (the app's own bar, the button off), «moved by +0.84 s» (the delay set, mpv told, a toast with Undo, the
// row's Undo puts it back), «already in sync» on a second tap, «could not sync» on silence (nothing changed), «not
// available» for a picture subtitle (mpv's PGS); the manual delay ±60 s in 0.05 s steps that repeat while held;
// targets ≥ 40 px (computer) / 48 px (phone), nothing yellow, amber or orange. Then the same on a stream (a link, no
// file). Shots only with --shots <dir>; --stream: that part alone.
const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const http = require('node:http'); const { execFileSync } = require('node:child_process');
const DIST = path.join(__dirname, '..', 'dist');
const argv = process.argv.slice(2); const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 400)); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function end() { console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0); }

// ---- the made-up episode: 60 s of talk, and its subtitle 0.84 s late
let seed = 11; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const DUR = 60; const SHIFT = 0.84; const bursts = []; for (let t = 1.5; t < DUR - 3;) { const len = 0.6 + rnd() * 2.2; bursts.push({ start: t, end: t + len }); t += len + 0.3 + rnd() * 1.6; }
function pcm(ss, len, silent) {
  const n = Math.round(len * 8000); const b = Buffer.alloc(n * 2); let s1 = 0;
  for (let i = 0; i < n; i++) { const t = ss + i / 8000; let v = (rnd() - 0.5) * 0.004; if (!silent) for (const x of bursts) if (t >= x.start && t < x.end) { const w = rnd() - 0.5; s1 = 0.6 * s1 + 0.4 * w; v += 0.35 * (0.35 + 0.65 * Math.abs(Math.sin(Math.PI * 5 * (t - x.start)))) * (w - s1); break; } b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32767))), i * 2); }
  return b;
}
const tc = (s, ass) => { const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return ass ? `${h}:${String(m).padStart(2, '0')}:${x.toFixed(2).padStart(5, '0')}` : `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${x.toFixed(3).padStart(6, '0').replace('.', ',')}`; };
const lines = bursts.map((b, i) => ({ s: b.start - 0.25 - SHIFT, e: b.end + 0.3 - SHIFT, text: `Line ${i + 1}` }));   // (0.84 s early: the delay it needs is +0.84)
const SRT = lines.map((l, i) => `${i + 1}\n${tc(l.s)} --> ${tc(l.e)}\n${l.text}\n`).join('\n');
const ASS = ['[Script Info]', 'ScriptType: v4.00+', '', '[V4+ Styles]', 'Format: Name, Fontname, Fontsize', 'Style: Default,Arial,48', '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text', ...lines.map((l) => `Dialogue: 0,${tc(l.s, 1)},${tc(l.e, 1)},Default,,0,0,0,,${l.text}`)].join('\n');

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('skip (no playwright)'); end(); return; }
  const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-subsync-'));
  try { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=5', '-f', 'lavfi', '-i', 'anullsrc=r=8000:cl=mono', '-map', '0:v', '-map', '1:a', '-t', String(DUR), '-c:v', 'libvpx', '-b:v', '60k', '-g', '5', '-c:a', 'libopus', '-b:a', '16k', path.join(MEDIA, 'clip.webm')]); }
  catch { console.log('ffmpeg not available — skipped'); end(); return; }
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webm': 'video/webm' };
  const web = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); let p = decodeURIComponent(u.pathname); if (p === '/') p = '/index.html';
    if (p === '/synth') { const b = pcm(Number(u.searchParams.get('ss')), Number(u.searchParams.get('t')), u.searchParams.get('mode') === 'silence'); res.writeHead(200, { 'content-type': 'application/octet-stream' }); res.end(b); return; }
    if (p === '/sub.srt') { res.writeHead(200, { 'content-type': 'text/plain' }); res.end(SRT); return; }
    if (p === '/sub.ass') { res.writeHead(200, { 'content-type': 'text/plain' }); res.end(ASS); return; }
    const f = p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : path.join(DIST, p);
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const size = fs.statSync(f).size; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); const type = MIME[path.extname(f)] || 'application/octet-stream';
    if (range) { const a = Number(range[1]), b = range[2] ? Number(range[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
    res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
  }).listen(0);
  const BASE = `http://127.0.0.1:${web.address().port}`;
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }); const errors = [];

  const stub = ([k, l, base]) => {
    // (ffmpeg stubbed: a stretch of sound asked for as raw samples is fetched from the test, a subtitle taken out is
    // the test's ASS; the «file» kept here by its temporary name. `__hold`: the run waits until released.)
    const files = new Map(); window.__ff = []; window.__mode = 'speech'; window.__calls = [];
    const ffmpeg = async (o) => {
      // (Cancelled: a few seconds of sound left in its file, as ffmpeg leaves them.)
      window.__ff.push(o.args); if (window.__hold && (await new Promise((r) => { window.__release = r; })) === 'cancel') { files.set(o.args[o.args.length - 1], new Uint8Array(48000)); return { code: 255, log: '' }; } if (window.__refuse) return { code: 1, log: '[https @ 0x55] HTTP error 403 Forbidden\nError opening input files: Server returned 403 Forbidden (access denied)\n' };
      const out = o.args[o.args.length - 1]; const a = o.args;
      if (a.includes('s16le')) { const ss = a[a.indexOf('-ss') + 1], t = a[a.indexOf('-t') + 1]; files.set(out, new Uint8Array(await (await fetch(`${base}/synth?ss=${ss}&t=${t}&mode=${window.__mode}`)).arrayBuffer())); }
      else if (a.includes('-c:s')) files.set(out, new Uint8Array(await (await fetch(`${base}/sub.ass`)).arrayBuffer()));
      return { code: 0, log: '' };
    };
    // (A temporary file is there from the start, empty; the page's own requests: the subtitle a stream comes with.)
    const writeTemp = async (n) => { files.set(`/tmp/kt/${n}`, new Uint8Array(0)); return `/tmp/kt/${n}`; };
    const http = (none) => async (o) => (o.url.endsWith('/sub.srt') ? { status: 200, headers: {}, body: btoa(await (await fetch(o.url)).text()) } : none);
    const ffmpegCancel = async () => { window.__cancels = (window.__cancels ?? 0) + 1; window.__release?.('cancel'); };
    if (k === 'pc') {
      localStorage.setItem('kt.pc.starter', '1');
      window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: () => () => {}, http: http(undefined), ffmpeg, ffmpegCancel, writeTemp, ffprobe: async () => ({ streams: [] }), ffmpegAvailable: async () => ({ ok: true }),
        siblings: async (p0) => [p0.replace(/\.webm$/, '.srt')],
        readFile: async (p0) => { if (files.has(p0)) return files.get(p0).buffer; if (p0.endsWith('.srt')) return (await fetch(`${base}/sub.srt`)).arrayBuffer(); throw new Error('none'); } },
      { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => undefined) });
    } else {
      const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d));
      const plugin = new Proxy({ addListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => undefined }; }, list: async () => ({ tasks: [] }),
        packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '1', size: 1 }, mpv: { version: 'm1', size: 1 }, abi: 'arm64-v8a' }),
        mpvAvailable: async () => ({ available: true }), mpvOpen: async (o) => { window.__calls.push(['open', o.url]); }, mpvSet: async (o) => { window.__calls.push(['set', o.name, o.value]); }, mpvCommand: async (o) => { window.__calls.push(['cmd', ...o.args]); }, mpvClose: async () => undefined,
        httpRequest: http({}), ffmpeg, ffmpegCancel, writeTemp: async (o) => ({ path: await writeTemp(o.name) }), ffprobe: async () => ({ json: JSON.stringify({ streams: [{ index: 0, codec_type: 'video', codec_name: 'hevc' }, { index: 1, codec_type: 'audio', codec_name: 'aac' }, { index: 2, codec_type: 'subtitle', codec_name: 'ass' }, { index: 3, codec_type: 'subtitle', codec_name: 'hdmv_pgs_subtitle' }] }) }),
        siblings: async () => ({ paths: [] }),
        localUrl: async (o) => (files.has(o.path) ? { url: URL.createObjectURL(new Blob([files.get(o.path)])) } : { url: o.path.startsWith("/tmp/") ? `${base}/none` : `${base}/media/clip.webm` }) },
      { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => ({})) });
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
    }
    if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('kr.lang', l); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player.hint', '1'); localStorage.setItem('kt.player', JSON.stringify({ autoSubs: false, resume: 'never', controlsTimeout: 30 })); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', playerPauseOverlay: false, subLangs: ['en'] })); }
  };
  for (const kind of argv.includes('--stream') ? [] : ['pc', 'phone']) for (const lang of ['en', 'ar']) {
    const tag = `${kind} ${lang}`; const W = kind === 'pc' ? 1280 : 412;
    const ctx = await br.newContext({ viewport: kind === 'pc' ? { width: 1280, height: 800 } : { width: 412, height: 860 }, colorScheme: 'dark', hasTouch: kind !== 'pc' });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`${tag}: ${e.message}`));
    await p.addInitScript(stub, [kind, lang, BASE]);
    await p.goto(`${BASE}/#/`); await p.waitForTimeout(800);
    const file = '/videos/Lantern Grove 01.webm';
    for (let i = 0; i < 5; i++) { await p.evaluate(([u, f]) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Lantern Grove 01', path: f } })), [`${BASE}/media/clip.webm`, file]); if (await p.waitForSelector('.kt-player', { timeout: 3000 }).then(() => true, () => false)) break; }
    const mpvOn = kind === 'phone' && !!(await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 6000 }).catch(() => null));
    if (kind === 'phone') ok(`${tag}: the phone plays the file in the in-app mpv`, mpvOn);
    const tracks = (pgs) => p.evaluate((pg) => { const e = window.__emit; e('mpv', { prop: 'duration', value: 60 }); e('mpv', { event: 'loaded' }); e('mpv', { prop: 'track-list', value: JSON.stringify([{ id: 1, type: 'video', codec: 'hevc', selected: true }, { id: 1, type: 'audio', lang: 'jpn', codec: 'aac', selected: true }, { id: 1, type: 'sub', lang: 'eng', codec: 'ass', title: 'Dialogue', selected: !pg }, { id: 2, type: 'sub', lang: 'eng', codec: 'hdmv_pgs_subtitle', title: 'Picture', selected: pg }]) }); e('mpv', { prop: 'pause', value: true }); e('mpv', { prop: 'time-pos', value: 5 }); }, pgs);
    if (mpvOn) await tracks(false); else await p.waitForFunction(() => document.querySelector('.kt-video')?.duration > 50, null, { timeout: 15000 }).catch(() => undefined);
    await sleep(kind === 'pc' ? 1500 : 500);
    const kt = () => p.evaluate(() => { const k = document.querySelector('.kt-player')?._kt; return { delay: k?.subDelay, scale: k?.subScale }; });
    const openSheet = async () => { await p.evaluate(() => { document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => x.remove()); document.querySelector('.kt-player')?.classList.remove('hide-ui'); document.querySelector('.kt-top [data-icon="subtitles"]')?.click(); }); /* (PLY2b: the timing is in the subtitle SETTINGS, behind the gear beside the close button) */ await p.waitForSelector('.sheet .kt-subtab[data-tab="delay"]', { timeout: 6000 }).catch(() => undefined); await p.evaluate(() => document.querySelector('.sheet .kt-subtab[data-tab="delay"]')?.click()); await p.waitForSelector('.sheet .kt-sync:not([hidden])', { timeout: 6000 }).catch(() => undefined); await sleep(300); await p.evaluate(() => document.querySelector('.sheet .kt-sync')?.scrollIntoView({ block: 'center' })); await sleep(200); };
    const row = () => p.evaluate(() => { const r = document.querySelector('.sheet .kt-sync'); if (!r) return null; const b = r.querySelector('.kt-sync-speech'); const bb = b.getBoundingClientRect(); const u = r.querySelector('.kt-sync-undo'); const bar = r.querySelector('.kt-sync-bar');
      return { hidden: r.hidden, state: r.dataset.state, btn: b.textContent.trim(), disabled: b.disabled, h: bb.height, w: bb.width, line: r.querySelector('.kt-sync-line').textContent, lineHidden: r.querySelector('.kt-sync-line').hidden, undo: !u.hidden, undoH: u.hidden ? 0 : u.getBoundingClientRect().height, bar: !bar.hidden, barW: bar.firstChild.style.width,
        spinner: !!r.querySelector('.spinner, progress'), colors: [...r.querySelectorAll('*')].map((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor]).flat() }; });
    const shot = async (name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `P10-${name}-${kind === 'pc' ? 'pc1280' : 'phone412'}-${lang}.png`) }); };
    const warm = (c) => { const m = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?/.exec(c); if (!m || (m[4] !== undefined && Number(m[4]) < 0.05)) return false; const [r, g, b] = [+m[1], +m[2], +m[3]]; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx - mn < 40) return false; let hue = mx === r ? ((g - b) / (mx - mn)) * 60 : mx === g ? (2 + (b - r) / (mx - mn)) * 60 : (4 + (r - g) / (mx - mn)) * 60; if (hue < 0) hue += 360; return hue >= 25 && hue <= 70; };
    const MIN = kind === 'pc' ? 40 : 48;
    // (A computer: «Auto sync» in the subtitle panel's sync menu — pc/subPanel.ts —, its verdict in the panel.)
    if (kind === 'pc') {
      const panel = async () => { if (!(await p.$('.pcx-subpanel'))) { await p.mouse.move(640, 300); await p.mouse.move(660, 320); await p.evaluate(() => document.querySelector('[data-ctl="subs-menu"]')?.click()); } await p.waitForSelector('.pcx-subpanel', { timeout: 5000 }).catch(() => undefined); await sleep(200); };
      const phase = () => p.evaluate(() => { const v = document.querySelector('.pcx-sp-verdict'); return v ? { phase: v.dataset.phase, text: v.textContent, colors: [...v.querySelectorAll('*')].map((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor]).flat() } : null; });
      const auto = async () => { await panel(); await p.click('.pcx-sp-syncbtn'); await sleep(100); await p.evaluate(() => document.querySelectorAll('.pcx-sp-mi')[1].click()); };
      const settled = () => p.waitForFunction(() => !['working', 'idle'].includes(document.querySelector('.pcx-sp-verdict')?.dataset.phase ?? 'idle'), null, { timeout: 20000 }).catch(() => undefined);
      await panel(); let v = await phase(); ok(`${tag}: the panel's verdict idle at first`, !!v && v.phase === 'idle', v);
      await p.evaluate(() => { window.__hold = true; }); await auto(); await p.waitForFunction(() => document.querySelector('.pcx-sp-verdict')?.dataset.phase === 'working', null, { timeout: 5000 }).catch(() => undefined); await sleep(150);
      v = await phase(); ok(`${tag}: working — said, with the app's bar`, v?.phase === 'working' && !!(await p.$('.pcx-sp-verdict .pcx-sp-bar i')), v); await shot('sync-working');
      await p.evaluate(() => { window.__hold = false; window.__release?.(); }); await settled(); await sleep(200);
      v = await phase(); const k = await kt();
      ok(`${tag}: synced — the delay +0.84 s (±80 ms), the move said, «Looks right» and «Still off» offered`, v?.phase === 'synced' && Math.abs(k.delay - SHIFT) <= 0.08 && /[0٠][.,٫][8٨]/.test(v.text) && !!(await p.$('.pcx-sp-thumb.bad')) && !!(await p.$('.pcx-sp-thumb:not(.bad)')), { v, k });
      const mem = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player.memory') || '{}'));
      ok(`${tag}: remembered for this video with the track`, Object.values(mem).some((m) => Math.abs((m.subDelay ?? 0) - SHIFT) <= 0.08 && !!m.subSyncTrack), mem);
      await shot('sync-moved');
      await p.click('.pcx-sp-thumb.bad'); await sleep(150); await p.evaluate(() => [...document.querySelectorAll('.pcx-sp-verdict .pcx-sp-use')].pop()?.click()); await sleep(250);
      const k4 = await kt(); ok(`${tag}: «Still off» → Undo puts the delay back (0)`, Math.abs(k4.delay) < 1e-9, k4);
      await p.evaluate(() => { window.__mode = 'silence'; }); await auto(); await settled(); await sleep(200);
      v = await phase(); const k3 = await kt(); ok(`${tag}: silence — «couldn't sync», «Try again» and «Sync manually» offered, nothing changed`, v?.phase === 'declined' && Math.abs(k3.delay) < 1e-9 && (await p.$$('.pcx-sp-verdict .pcx-sp-use')).length === 2, { v, k3 });
      ok(`${tag}: nothing yellow, amber or orange in the verdict`, !v.colors.some(warm), v.colors.filter(warm)); await shot('sync-fail');
      await p.evaluate(() => { window.__mode = 'speech'; });
      const plus = (await p.$$('.pcx-sp-delay .pcx-sp-step'))[1]; await plus.click(); await sleep(120); const k5 = await kt();
      ok(`${tag}: one click on + → +0.05 s`, Math.abs(k5.delay - 0.05) < 1e-9, k5);
      const bb = await plus.boundingBox(); ok(`${tag}: the steppers ≥ 28 px`, bb.height >= 28, bb);
      await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await p.mouse.down(); await sleep(1000); await p.mouse.up(); await sleep(150); const k6 = await kt();
      ok(`${tag}: held for a second → it repeats (${k6.delay} s), in 0.05 s steps`, k6.delay >= 0.3 && Math.abs(k6.delay * 20 - Math.round(k6.delay * 20)) < 1e-6, k6);
      await ctx.close(); continue;
    }

    await openSheet(); let r = await row();
    ok(`${tag}: «Sync to speech» shown for the subtitle on screen, idle`, r && !r.hidden && r.state === 'idle' && !r.disabled && r.lineHidden, r);
    ok(`${tag}: the button ≥ ${MIN} px tall, the steppers too`, r && r.h >= MIN - 0.5 && (await p.$$eval('.sheet .progress-ctl .icon-btn', (bs) => bs.map((b) => b.getBoundingClientRect().height))).every((x) => x >= MIN - 0.5), r && r.h);
    await shot('sync-idle');
    // working
    await p.evaluate(() => { window.__hold = true; }); await p.click('.sheet .kt-sync-speech'); await p.waitForFunction(() => document.querySelector('.sheet .kt-sync')?.dataset.state === 'working', null, { timeout: 5000 }).catch(() => undefined); await sleep(150);
    r = await row(); ok(`${tag}: working — the app's own bar, the button off, the step told, no spinner`, r.state === 'working' && r.disabled && r.bar && parseFloat(r.barW) > 0 && !r.lineHidden && !r.spinner, r);
    await shot('sync-working');
    await p.evaluate(() => { window.__hold = false; window.__release?.(); });
    await p.waitForFunction(() => ['moved', 'insync', 'fail'].includes(document.querySelector('.sheet .kt-sync')?.dataset.state), null, { timeout: 20000 }).catch(() => undefined); await sleep(200);
    r = await row(); let k = await kt();
    ok(`${tag}: moved — the delay +0.84 s (±80 ms): ${k.delay}`, r.state === 'moved' && Math.abs(k.delay - SHIFT) <= 0.08 && k.scale === 1 && /0\.8\d/.test(r.line) && r.undo && r.undoH >= MIN - 0.5, { r, k });
    ok(`${tag}: a toast says it, with Undo`, await p.evaluate(() => { const tt = document.querySelector('.toast'); return !!tt && /0\.8\d/.test(tt.textContent) && !!tt.querySelector('button'); }));
    const args = await p.evaluate(() => window.__ff.find((a) => a.includes('s16le')));
    ok(`${tag}: ffmpeg asked for one stretch of mono 8 kHz samples from the file (no whole-file read)`, !!args && args.includes('-ss') && args.includes('-t') && args[args.indexOf('-ar') + 1] === '8000' && args[args.indexOf('-ac') + 1] === '1' && args[args.indexOf('-i') + 1] === file, args);
    if (mpvOn) { const c = await p.evaluate(() => window.__calls); const sd = c.filter((x) => x[0] === 'set' && x[1] === 'sub-delay').pop(); ok(`${tag}: mpv told the delay (sub-delay ${sd && sd[2]}) and the scale (sub-speed 1)`, sd && Math.abs(Number(sd[2]) - k.delay) < 0.001 && c.some((x) => x[0] === 'set' && x[1] === 'sub-speed' && Number(x[2]) === 1), c.slice(-6)); }
    const mem = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player.memory') || '{}'));
    ok(`${tag}: remembered for this video with the track`, Object.values(mem).some((m) => Math.abs((m.subDelay ?? 0) - SHIFT) <= 0.08 && m.subScale === 1 && !!m.subSyncTrack), mem);
    await shot('sync-moved');
    // in sync now
    await p.evaluate(() => document.querySelectorAll('.toast').forEach((x) => x.remove())); await p.click('.sheet .kt-sync-speech');
    await p.waitForFunction(() => ['insync', 'moved', 'fail'].includes(document.querySelector('.sheet .kt-sync')?.dataset.state) && !document.querySelector('.sheet .kt-sync-speech').disabled, null, { timeout: 20000 }).catch(() => undefined); await sleep(200);
    r = await row(); const k2 = await kt(); ok(`${tag}: a second tap — «already in sync», nothing changed`, r.state === 'insync' && k2.delay === k.delay && !r.undo, { r, k2 });
    await shot('sync-insync');
    await p.evaluate(() => { const k0 = document.querySelector('.kt-player')._kt; void k0; });
    // could not sync: silence
    await p.evaluate(() => { window.__mode = 'silence'; }); await p.click('.sheet .kt-sync-speech');
    await p.waitForFunction(() => document.querySelector('.sheet .kt-sync')?.dataset.state === 'fail', null, { timeout: 20000 }).catch(() => undefined); await sleep(200);
    r = await row(); const k3 = await kt(); ok(`${tag}: silence — «could not sync», nothing changed`, r.state === 'fail' && k3.delay === k.delay && !r.lineHidden, { r, k3 });
    ok(`${tag}: nothing yellow, amber or orange in the row`, !r.colors.some(warm), r.colors.filter(warm));
    await shot('sync-fail');
    // Undo from «moved»: back to before
    await p.evaluate(() => { window.__mode = 'speech'; }); await p.evaluate(() => { const b = document.querySelector('.sheet .kt-delay-box'); b.value = '0'; b.dispatchEvent(new Event('change')); });
    await p.click('.sheet .kt-sync-speech'); await p.waitForFunction(() => document.querySelector('.sheet .kt-sync')?.dataset.state === 'moved', null, { timeout: 20000 }).catch(() => undefined);
    await p.click('.sheet .kt-sync-undo'); await sleep(200); const k4 = await kt(); r = await row();
    ok(`${tag}: the row's Undo puts the delay back (0)`, k4.delay === 0 && r.state === 'idle', { k4, r });
    // manual delay: 0.05 a tap, repeats while held, ±60
    const plus = await p.$('.sheet .progress-ctl .icon-btn[data-icon="plus"]') ?? (await p.$$('.sheet .progress-ctl .icon-btn'))[1];
    await plus.click(); await sleep(120); const k5 = await kt();
    ok(`${tag}: one tap on + → +0.05 s`, Math.abs(k5.delay - 0.05) < 1e-9, k5);
    const bb = await plus.boundingBox(); await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await p.mouse.down(); await sleep(1000); await p.mouse.up(); await sleep(150); const k6 = await kt();
    ok(`${tag}: held for a second → it repeats (${k6.delay} s), in 0.05 s steps`, k6.delay >= 0.3 && Math.abs(k6.delay * 20 - Math.round(k6.delay * 20)) < 1e-6, k6);
    await p.evaluate(() => { const b = document.querySelector('.sheet .kt-delay-box'); b.value = '75'; b.dispatchEvent(new Event('change')); }); const k7 = await kt();
    ok(`${tag}: typed 75 → kept at the 60 s limit`, k7.delay === 60 && (await p.inputValue('.sheet .kt-delay-box')) === '60.00', k7);
    await p.evaluate(() => { const b = document.querySelector('.sheet .kt-delay-box'); b.value = '0'; b.dispatchEvent(new Event('change')); });
    // (S19) the offset bar over the picture, from the Timing tab: ±0.5 / ±0.1, Discard back to where it opened, 48 px, left to right
    await openSheet(); await p.click('.sheet .kt-syncbar-open'); await p.waitForSelector('.kt-player .kt-syncbar', { timeout: 4000 }).catch(() => undefined); await sleep(200);
    const sb = await p.evaluate(() => { const b = document.querySelector('.kt-player .kt-syncbar'); if (!b) return null; return { dir: b.getAttribute('dir'), role: b.getAttribute('role'), steps: [...b.querySelectorAll('.kt-sb-step')].map((x) => x.textContent), sheet: !!document.querySelector('.sheet:not(.closing)'), small: [...b.querySelectorAll('button')].filter((x) => x.offsetParent && !x.classList.contains('kt-sb-reset')).map((x) => x.getBoundingClientRect()).filter((r) => r.height < 47.5 || r.width < 47.5).length, discard: b.querySelector('.kt-sb-discard').hidden }; });
    ok(`${tag}: the offset bar over the picture — a toolbar, left to right, −0.5 −0.1 +0.1 +0.5, every target ≥ 48 px, no Discard yet`, !!sb && sb.dir === 'ltr' && sb.role === 'toolbar' && sb.steps.length === 4 && /0[.,٫]5/.test(sb.steps[0].replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c))) && sb.small === 0 && sb.discard, sb);
    await p.click('.kt-syncbar .kt-sb-step:nth-of-type(4)'); await p.click('.kt-syncbar .kt-sb-step:nth-of-type(3)'); await sleep(350); const k8 = await kt();
    const dirty = await p.evaluate(() => !document.querySelector('.kt-syncbar .kt-sb-discard').hidden);
    ok(`${tag}: +0.5 then +0.1 → +0.6 s, Discard offered`, Math.abs(k8.delay - 0.6) < 1e-9 && dirty, { k8, dirty });
    await shot('syncbar');
    await p.click('.kt-syncbar .kt-sb-discard'); await sleep(200); const k9 = await kt();
    ok(`${tag}: Discard → back to the delay it opened with, the bar gone`, k9.delay === 0 && !(await p.$('.kt-player .kt-syncbar')), k9);
    // picture subtitles (mpv's PGS)
    if (mpvOn) {
      await tracks(true); await sleep(300); await openSheet(); r = await row();
      ok(`${tag}: a picture subtitle — «not available», the button off`, r && !r.hidden && r.state === 'picture' && r.disabled && !r.lineHidden, r);
      await shot('sync-picture');
    }
    await ctx.close();
  }
  // ---- a stream (a link with headers, no file here — streamSound.ts): the row under a subtitle from outside only, the
  // wait for 20 s ahead, working with the stream's own headers, the picture's room running out, moved, refused; and the
  // automatic run, quiet until it has something to say, not on mobile data.
  for (const kind of ['phone', 'pc']) for (const lang of kind === 'pc' ? ['en'] : ['en', 'ar']) {
    const tag = `${kind} ${lang} stream`; const ctx = await br.newContext({ viewport: kind === 'pc' ? { width: 1440, height: 900 } : { width: 412, height: 915 }, deviceScaleFactor: SHOTS && kind !== 'pc' ? 2 : 1, colorScheme: 'dark', hasTouch: kind !== 'pc' });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`${tag}: ${e.message}`));
    await p.addInitScript(stub, [kind, lang, BASE]); await p.goto(`${BASE}/#/`); await p.waitForTimeout(800);
    const URL0 = `${BASE}/media/clip.webm`; const shot = async (name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `stream-${name}-${kind}-${lang}.png`) }); };
    const play = async (name, subs) => { await p.evaluate(([u, n, ss]) => { window.__ff.length = 0; window.__cancels = 0; window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: n, headers: { Referer: 'https://site.example/', 'User-Agent': 'Player/1' }, ...(ss ? { subs: ss } : {}) } })); }, [`${URL0}?${encodeURIComponent(name)}`, name, subs]); await p.waitForSelector('.kt-player', { timeout: 6000 }).catch(() => undefined);
      if (kind === 'phone') { await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 6000 }).catch(() => null); await p.evaluate(() => { const e = window.__emit; e('mpv', { prop: 'duration', value: 60 }); e('mpv', { event: 'loaded' }); e('mpv', { prop: 'track-list', value: JSON.stringify([{ id: 1, type: 'video', codec: 'hevc', selected: true }, { id: 1, type: 'audio', lang: 'jpn', codec: 'aac', selected: true }]) }); e('mpv', { prop: 'time-pos', value: 1 }); e('mpv', { prop: 'pause', value: false }); }); }
      else await p.waitForFunction(() => document.querySelector('.kt-video')?.duration > 50, null, { timeout: 15000 }).catch(() => undefined); await sleep(600); };
    const ahead = (v) => p.evaluate((x) => window.__emit('mpv', { prop: 'demuxer-cache-time', value: x }), v);
    const drop = (name) => p.evaluate(async ([n, b]) => { const f = new File([await (await fetch(`${b}/sub.srt`)).text()], n); const d = new DataTransfer(); d.items.add(f); document.querySelector('.kt-player').dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true })); }, [name, BASE]);
    const leave = async () => { await p.evaluate(() => { document.querySelectorAll('.sheet, .sheet-scrim, .toast').forEach((x) => x.remove()); document.querySelector('.kt-player')?.dispatchEvent(new CustomEvent('kt-close')); }); await sleep(500); };
    const ffs = () => p.evaluate(() => window.__ff.filter((a) => a.includes('s16le')));
    const headersOk = (a) => !!a && a[a.indexOf('-user_agent') + 1] === 'Player/1' && a[a.indexOf('-headers') + 1] === 'Referer: https://site.example/\r\n' && a[a.indexOf('-i') + 1].startsWith(URL0);
    if (kind === 'pc') {
      await play('Lantern Grove 02'); await drop('Lantern Grove 02.srt'); await sleep(700);
      const panel = async () => { if (!(await p.$('.pcx-subpanel'))) { await p.mouse.move(640, 300); await p.mouse.move(660, 320); await p.evaluate(() => document.querySelector('[data-ctl="subs-menu"]')?.click()); } await p.waitForSelector('.pcx-subpanel', { timeout: 5000 }).catch(() => undefined); await sleep(250); };
      const v = () => p.evaluate(() => { const x = document.querySelector('.pcx-sp-verdict'); return x ? { phase: x.dataset.phase, text: x.textContent, btns: x.querySelectorAll('.pcx-sp-use').length } : null; }); const menu = async () => { await panel(); await p.click('.pcx-sp-syncbtn'); await sleep(350); return p.evaluate(() => { const b = document.querySelectorAll('.pcx-sp-mi')[1]; return { off: b.disabled, text: b.textContent }; }); };
      const at = (ph) => p.waitForFunction((x) => document.querySelector('.pcx-sp-verdict')?.dataset.phase === x, ph, { timeout: 20000 }).then(() => true, () => false);
      await p.evaluate(() => document.querySelectorAll('.toast').forEach((x) => x.remove())); const m = await menu(); ok(`${tag}: «Auto sync» can be pressed for a subtitle from outside`, !m.off, m); await shot('ready');
      await p.evaluate(() => { window.__hold = true; }); await p.evaluate(() => document.querySelectorAll('.pcx-sp-mi')[1].click()); ok(`${tag}: working`, await at('working')); await p.waitForFunction(() => window.__ff.length > 0, null, { timeout: 5000 }).catch(() => undefined); await sleep(600); await shot('working');
      ok(`${tag}: ffmpeg reads the link with the stream's headers`, headersOk((await ffs())[0]), (await ffs())[0]);
      await p.evaluate(() => { window.__hold = false; window.__release?.(); }); const done = await at('synced'); const d = await p.evaluate(() => document.querySelector('.kt-player')._kt.subDelay); ok(`${tag}: done — ${d} s`, done && Math.abs(d - SHIFT) <= 0.08, { v: await v(), d }); await sleep(250); await shot('done');
      const box = await p.evaluate(() => { const r = (s) => { const b = document.querySelector(s)?.getBoundingClientRect(); return b && [b.left, b.top, b.right, b.bottom].map(Math.round); }; return { note: r('.toast.undo-snack'), panel: r('.pcx-subpanel') }; }); ok(`${tag}: the note with Undo is one line's height, clear of the panel`, box.note && box.note[3] - box.note[1] < 90 && (box.note[2] <= box.panel[0] || box.note[3] <= box.panel[1] || box.note[1] >= box.panel[3]), box);
      await p.evaluate(() => { window.__refuse = true; }); await menu(); await p.evaluate(() => document.querySelectorAll('.pcx-sp-mi')[1].click()); const no = await at('refused'); const n = (await ffs()).length; ok(`${tag}: refused — said, «Sync manually» only, one request`, no && (await v()).btns === 1 && n === 2, { v: await v(), n }); await sleep(250); await shot('refused');
      await menu(); await p.evaluate(() => document.querySelectorAll('.pcx-sp-mi')[1].click()); await sleep(900); ok(`${tag}: pressed again — the server is not asked again`, (await ffs()).length === n && (await v()).phase === 'refused', { n: (await ffs()).length });
      await leave(); await play('Lantern Grove 03', [`${BASE}/sub.srt`]); await p.waitForFunction(() => /Line \d/.test(document.querySelector('.kt-player')?.textContent ?? ''), null, { timeout: 12000 }).catch(() => undefined); const o = await menu(); const on = await p.evaluate(() => /sub\.srt/.test(document.querySelector('.pcx-subpanel')?.textContent ?? '')); const fit = await p.evaluate(() => [...document.querySelectorAll('.pcx-sp-mi')].filter((b) => b.offsetWidth).every((b) => { const [a, z] = [b.querySelector('.grow'), b.querySelector('small')]; return !a || !z || a.scrollWidth <= a.clientWidth + 1; }));
      ok(`${tag}: the subtitle the stream came with — «Auto sync» off, with why, no label over another`, on && o.off && o.text.length > 'Auto sync'.length && fit, { o, on, fit }); await shot('own'); await ctx.close(); continue;
    }
    const openSheet = async () => { await p.evaluate(() => { document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => x.remove()); document.querySelector('.kt-player')?.classList.remove('hide-ui'); document.querySelector('.kt-top [data-icon="subtitles"]')?.click(); }); await p.waitForSelector('.sheet .kt-subtab[data-tab="delay"]', { timeout: 6000 }).catch(() => undefined); await p.evaluate(() => document.querySelector('.sheet .kt-subtab[data-tab="delay"]')?.click()); await p.waitForSelector('.sheet .kt-sync:not([hidden])', { timeout: 6000 }).catch(() => undefined); await sleep(400); };
    const row = () => p.evaluate(() => { const x = document.querySelector('.sheet .kt-sync'); if (!x) return null; const b = x.querySelector('.kt-sync-speech'); return { hidden: x.hidden, state: x.dataset.state, off: b.disabled, h: b.getBoundingClientRect().height, line: x.querySelector('.kt-sync-line').textContent, hint: x.querySelector('small').textContent, wide: x.scrollWidth > x.clientWidth + 1 }; });
    const show = () => p.evaluate(() => document.querySelector('.sheet .kt-sync')?.scrollIntoView({ block: 'center' })); const at = (st) => p.waitForFunction((x) => document.querySelector('.sheet .kt-sync')?.dataset.state === x, st, { timeout: 20000 }).then(() => true, () => false);
    await play('Lantern Grove 02'); await drop('Lantern Grove 02.srt'); await sleep(700); await ahead(6); await p.evaluate(() => document.querySelectorAll('.toast').forEach((x) => x.remove())); await openSheet(); await show(); let q = await row();
    ok(`${tag}: the row is there for a subtitle from outside, its hint says it reads a little of the stream, ≥ 48 px`, q && !q.hidden && !q.off && q.h >= 47.5 && !q.wide && q.hint.length > 40, q); await sleep(250); await shot('ready');
    await p.evaluate(() => { window.__hold = true; }); await p.click('.sheet .kt-sync-speech'); await at('working'); await sleep(700); q = await row(); const waiting = q.line; ok(`${tag}: 6 s loaded ahead — it waits, nothing asked of the server`, q.state === 'working' && (await ffs()).length === 0 && q.line.length > 10, q); await shot('waiting');
    await ahead(40); await p.waitForFunction(() => window.__ff.length > 0, null, { timeout: 5000 }).catch(() => undefined); await sleep(200); q = await row(); ok(`${tag}: 40 s ahead — reading, with the stream's headers`, q.state === 'working' && q.line !== waiting && headersOk((await ffs())[0]), { q, a: (await ffs())[0] }); await shot('working');
    await ahead(3); await p.waitForFunction(() => window.__cancels > 0, null, { timeout: 5000 }).catch(() => undefined); await sleep(700); q = await row(); ok(`${tag}: under 5 s ahead — ffmpeg stopped, it waits again`, (await p.evaluate(() => window.__cancels)) === 1 && q.line === waiting, q);
    await p.evaluate(() => { window.__hold = false; }); await ahead(45); const moved = await at('moved'); const d = await p.evaluate(() => document.querySelector('.kt-player')._kt.subDelay); ok(`${tag}: done — ${d} s`, moved && Math.abs(d - SHIFT) <= 0.08, { q: await row(), d }); await show(); await sleep(250); await shot('done');
    await p.evaluate(() => { window.__refuse = true; document.querySelectorAll('.toast').forEach((x) => x.remove()); }); const n0 = (await ffs()).length; await p.click('.sheet .kt-sync-speech'); const no = await at('refused'); q = await row(); ok(`${tag}: refused — said, the button off, asked once`, no && q.off && q.line.length > 10 && !q.wide && (await ffs()).length === n0 + 1, { q, n: (await ffs()).length - n0 }); await show(); await sleep(250); await shot('refused');
    await p.evaluate(() => { const now = Date.now; Date.now = () => now() + 16 * 60000; }); for (let i = 0; i < 4; i++) { await openSheet(); await sleep(300); q = await row(); if (q) break; } /* (the clock moved on: the stream is looked at again first, as after a sleep) */ ok(`${tag}: a quarter of an hour later the button may be pressed again`, q.state === 'idle' && !q.off, q); await leave();
    if (lang === 'en') {
      // (the automatic run: quiet, then offered; on mobile data not at all; leaving stops ffmpeg)
      await p.evaluate(() => { window.__refuse = false; localStorage.setItem('kt.player.subs.v1', JSON.stringify({ autoSync: true })); localStorage.removeItem('kt.player.memory'); }); await p.reload(); await p.waitForTimeout(800);
      await p.evaluate(() => { Object.defineProperty(navigator, 'connection', { configurable: true, value: { type: 'cellular' } }); }); await play('Lantern Grove 03'); await ahead(40); await drop('Lantern Grove 03.srt'); await sleep(2500); ok(`${tag}: by itself, on mobile data with «Wi-Fi only» — not read`, (await ffs()).length === 0); await leave();
      await p.evaluate(() => { Object.defineProperty(navigator, 'connection', { configurable: true, value: { type: 'wifi' } }); window.__hold = true; }); await play('Lantern Grove 04'); await ahead(40); await drop('Lantern Grove 04.srt'); await p.waitForFunction(() => window.__ff.length > 0, null, { timeout: 8000 }).catch(() => undefined);
      ok(`${tag}: by itself on Wi-Fi — read, nothing said meanwhile`, (await ffs()).length === 1 && !(await p.$('.kt-sv')), await ffs()); await p.evaluate(() => { window.__hold = false; window.__release?.(); }); const offer = await p.waitForSelector('.kt-sv[data-phase="offer"], .kt-sv[data-phase="synced"]', { timeout: 15000 }).then(() => true, () => false); await sleep(300); ok(`${tag}: a result — offered over the picture`, offer); await p.evaluate(() => document.querySelector('.kt-player')?.classList.remove('hide-ui')); await sleep(300);
      const under = await p.evaluate(() => { const c = document.querySelector('.kt-sv').getBoundingClientRect(); return [...document.querySelectorAll('.kt-top button')].filter((b) => b.offsetParent).filter((b) => { const r = b.getBoundingClientRect(); return r.left < c.right && r.right > c.left && r.top < c.bottom && r.bottom > c.top; }).map((b) => b.dataset.icon || b.title); }); ok(`${tag}: the offer covers none of the player's buttons`, !under.length, under); await shot('auto-offer'); await leave();
      await p.evaluate(() => { window.__hold = false; }); await play('Lantern Grove 06', [`${BASE}/sub.srt`]); await ahead(40); const on = await p.waitForFunction(() => /Line \d/.test(document.querySelector('.kt-player')?.textContent ?? ''), null, { timeout: 12000 }).then(() => true, () => false); await sleep(600); await openSheet(); q = await row(); ok(`${tag}: the subtitle the stream came with — on, no row for it, nothing read`, on && q?.hidden && (await ffs()).length === 0, { on, q, n: (await ffs()).length }); await leave();
      await p.evaluate(() => { window.__hold = true; }); await play('Lantern Grove 05'); await ahead(40); await drop('Lantern Grove 05.srt'); await p.waitForFunction(() => window.__ff.length > 0, null, { timeout: 8000 }).catch(() => undefined); await leave(); await sleep(800); ok(`${tag}: the video left while it reads — ffmpeg cancelled`, (await p.evaluate(() => window.__cancels)) === 1 && !(await p.$('.kt-player')), await p.evaluate(() => window.__cancels));
    }
    await ctx.close();
  }
  ok('no page errors', !errors.length, errors);
  await br.close(); web.close(); fs.rmSync(MEDIA, { recursive: true, force: true }); end();
})().catch((e) => { console.error(e); process.exit(1); });
