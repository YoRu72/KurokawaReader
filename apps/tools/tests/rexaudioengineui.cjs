// node tests/rexaudioengineui.cjs [--shots <dir>] — the audio menu's and mpv's engine options in the page (stubbed
// mpv, made-up files): on the phone (upright and on its side, English and Arabic) the audio menu's channels (live:
// audio-channels, the swap's pan filter), «Add an audio file» (picked by place → audio-add, remembered for the video),
// «Set as default» (the delay setting), the sync assistant (heard → spotted: the delay counted and applied), its two
// buttons left to right in Arabic, every target ≥ 48 px; the picture menu's debanding (GPU: deband=yes and its
// strength sliders; CPU: the gradfun filter) and Anime4K's chips; Settings → Player → Decoding's mpv rows (profile,
// Vulkan, codecs, input.conf, Lua scripts; switches, not check boxes) and the codec sheet; on a computer (1258 × 976)
// the audio popover's sync assistant, channels and audio file. Shots only with --shots.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const { showGroup } = require('./playergroups.cjs');
const DIST = process.env.KT_DIST || path.join(__dirname, '..', 'dist');
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })(); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 400000).unref();
const shot = async (p, name) => { if (!SHOTS) return; await p.waitForTimeout(350); await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };

/** The phone's plugin, stubbed: mpv answering, a picker giving a made-up file's place, two made-up decoders. */
function phoneStub([lang]) {
  const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d)); window.__calls = [];
  window.__mpv = { 'paused-for-cache': 'no', 'video-params/w': '1920', 'video-params/h': '1080', 'time-pos': '30.000000', duration: '1420.000000', pause: 'no', sid: 'no', 'secondary-sid': 'no', 'hwdec-current': 'mediacodec', 'track-list': JSON.stringify([{ id: 1, type: 'video', selected: true }, { id: 1, type: 'audio', lang: 'jpn', title: 'Japanese 2.0', selected: true }, { id: 2, type: 'audio', lang: 'eng', title: 'English 5.1', selected: false }]) };
  const task = { id: 't1', kind: 'http', name: 'Show 04.mkv', source: { url: 'https://x/f.mkv' }, dir: '/sdcard/Download', state: 'done', done: 100, total: 100, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Show 04.mkv', size: 100, done: 100, priority: 1 }], addedAt: Date.now(), engine: 'native' };
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: new Proxy({
    addListener: async (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => { listeners[ev] = (listeners[ev] || []).filter((x) => x !== fn); } }; },
    list: async () => ({ tasks: [task] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
    packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '1', size: 1 }, mpv: { version: 'm1', size: 1 }, shaders: { version: '2', size: 1, dir: '/data/packs/shaders/files' }, abi: 'arm64-v8a' }),
    mpvAvailable: async () => ({ available: true }), fontsPut: async (o) => ({ path: '/f/kt-' + o.name, dir: '/f' }),
    mpvOpen: async (o) => { window.__calls.push(['open', o.url, o.options]); setTimeout(() => { window.__emit('mpv', { event: 'start' }); window.__emit('mpv', { prop: 'track-list', value: window.__mpv['track-list'] }); window.__emit('mpv', { prop: 'duration', value: 1420 }); window.__emit('mpv', { prop: 'video-params/w', value: 1920 }); window.__emit('mpv', { prop: 'video-params/h', value: 1080 }); window.__emit('mpv', { event: 'loaded' }); window.__emit('mpv', { prop: 'pause', value: false }); }, 50); },
    mpvSet: async (o) => { window.__calls.push(['set', o.name, String(o.value)]); },
    mpvCommand: async (o) => { window.__calls.push(['cmd', ...o.args]); },
    mpvClose: async () => { window.__calls.push(['close']); }, mpvTimeRate: async () => undefined,
    mpvGet: async (o) => ({ value: o.name in window.__mpv ? window.__mpv[o.name] : null }),
    pickFile: async () => ({ paths: ['/storage/emulated/0/Download/Show 04 [English dub].mka'] }),
    mpvCodecs: async () => ({ codecs: [{ name: 'c2.qti.hevc.decoder', mime: 'video/hevc', kind: 'video', label: 'H.265 (HEVC)', hw: true, w: 8192, h: 4320 }, { name: 'c2.android.av1.decoder', mime: 'video/av01', kind: 'video', label: 'AV1', hw: false, w: 2048, h: 2048 }, { name: 'c2.android.opus.decoder', mime: 'audio/opus', kind: 'audio', label: 'Opus', hw: false }] }),
    localUrl: async () => ({ url: 'http://127.0.0.1:9/file' }), streamUrl: async () => ({ url: 'http://127.0.0.1:9/t1/0' }),
  }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) } };
  if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
  localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang, uiMode: 'dark' })); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player.hint', '1');
  localStorage.setItem('kt.player', JSON.stringify({ luaOn: true, luaScripts: [{ name: 'skip-intro', code: 'mp.add_key_binding(nil, "skip-intro", function() end)', on: true }] }));
}


/** A computer's shell with mpv, stubbed (Windows): the file loads, its tracks; a picker giving a made-up file's place. */
function pcStub([lang]) {
  if (!localStorage.getItem('seeded')) { localStorage.setItem('seeded', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang, uiMode: 'dark', playerPauseOverlay: false })); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); }
  const any = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : async () => undefined) });
  let cb = null; window.__sets = []; window.__cmds = []; window.__ev = (e) => cb && cb(e);
  window.__mpv = { duration: '1420.000000', 'time-pos': '30.000000', pause: 'no', 'video-params/w': '1920', 'video-params/h': '1080', 'track-list': JSON.stringify([{ id: 1, type: 'video', codec: 'h264', selected: true }, { id: 1, type: 'audio', codec: 'aac', lang: 'jpn', title: 'Japanese 2.0', selected: true, 'demux-channel-count': 2 }, { id: 2, type: 'audio', codec: 'eac3', lang: 'eng', title: 'English 5.1', selected: false, 'demux-channel-count': 6 }]) };
  window.kurokawaTools = any({ platform: 'desktop', available: true, os: 'windows', list: async () => [], onTasks: (c) => { c([]); return () => {}; }, on: () => () => {}, defaultDir: async () => 'C:/d',
    mpvAvailable: async () => ({ available: true, path: 'C:/kt/libmpv-2.dll' }), onMpv: (c) => { cb = c; return () => { cb = null; }; },
    mpvOpen: async () => { setTimeout(() => { for (const k of ['duration', 'video-params/w', 'video-params/h']) window.__ev({ prop: k, value: Number(window.__mpv[k]) }); window.__ev({ prop: 'track-list', value: window.__mpv['track-list'] }); window.__ev({ prop: 'pause', value: false }); window.__ev({ event: 'loaded' }); }, 200); },
    mpvGet: async (o) => ({ value: o.name in window.__mpv ? window.__mpv[o.name] : null }),
    mpvSet: async (o) => { window.__sets.push([o.name, String(o.value)]); window.__mpv[o.name] = o.value; },
    mpvCommand: async (o) => { window.__cmds.push(o.args); }, mpvClose: async () => undefined, mpvRect: async () => undefined,
    pickFile: async () => ['C:\\Videos\\Harbour Lights 01 [commentary].mka'] });
}

(async () => {
  const web = serve().listen(0); const port = web.address().port; const br = await chromium.launch();
  const targets = (p, sel) => p.evaluate((sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(); return Math.min(r.width, r.height); }), sel);
  for (const lang of process.env.KT_ONLY_PC ? [] : ['en', 'ar']) for (const [vw, vh] of [[390, 844], [844, 390]]) {
    const tag = `${lang} ${vw}x${vh}`; const upright = vh > vw;
    let ctx = await br.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, colorScheme: 'dark' });
    await ctx.addInitScript(phoneStub, [lang]);
    let p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForSelector('.task-card', { timeout: 15000 });
    await p.click('.task-card button[aria-label="Play"], .task-card button[aria-label="تشغيل"], .task-card button.primary'); await p.waitForTimeout(300); if (await p.$('.get-card')) await p.click('.get-card .btn.primary');
    await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 }); await p.waitForTimeout(1200);
    const calls = () => p.evaluate(() => window.__calls); const mark = async () => (await calls()).length; const since = async (n) => (await calls()).slice(n);
    // ---- the audio menu
    await p.evaluate(() => { document.querySelector('.kt-player')?.classList.remove('hide-ui'); document.querySelector('.kt-top .kt-rg.tr [data-icon="music"]')?.click(); });
    await p.waitForSelector('.sheet[data-menu="audio"] .kt-sync', { timeout: 8000 }).catch(() => undefined);
    const has = await p.evaluate(() => ({ chips: [...document.querySelectorAll('.sheet .kt-chan-chips .chip')].map((b) => b.dataset.chan), add: !!document.querySelector('.sheet .kt-audio-add'), def: !!document.querySelector('.sheet .kt-delay-default'), sync: document.querySelectorAll('.sheet .kt-sync-btn').length }));
    ok(`${tag}: the audio menu has the channels (5), an audio file, «Set as default», the sync assistant`, has.chips.join() === 'auto,all,stereo,mono,swap' && has.add && has.def && has.sync === 2, has);
    const small = (await targets(p, '.sheet .kt-chan-chips .chip, .sheet .kt-audio-add, .sheet .kt-delay-default, .sheet .kt-sync-btn')).filter((x) => x < 47.5);
    ok(`${tag}: its targets ≥ 48 px`, !small.length, small);
    const order = await p.evaluate(() => [...document.querySelectorAll('.sheet .kt-sync-btn')].map((b) => Math.round(b.getBoundingClientRect().left)));
    ok(`${tag}: «Sound heard» left of «Sound spotted» (left to right in every language)`, order.length === 2 && order[0] < order[1], order);
    if (lang === 'en' && upright) await shot(p, 'phone-audio-menu-top-en-390x844');
    await p.evaluate(() => document.querySelector('.sheet .kt-sync').scrollIntoView({ block: 'center' })); await shot(p, `phone-audio-menu-${lang}-${vw}x${vh}`);
    let n = await mark(); await p.evaluate(() => document.querySelector('.sheet .kt-chan-chips [data-chan="swap"]').click()); await p.waitForTimeout(150);
    let s = await since(n); ok(`${tag}: «Left and right swapped» → stereo and the pan filter, live`, s.some((x) => x[1] === 'audio-channels' && x[2] === 'stereo') && s.some((x) => x[1] === 'af' && x[2].includes('pan=stereo|c0=c1|c1=c0')), s);
    n = await mark(); await p.evaluate(() => document.querySelector('.sheet .kt-chan-chips [data-chan="all"]').click()); await p.waitForTimeout(150);
    s = await since(n); ok(`${tag}: «All channels» → audio-channels auto, the pan filter gone`, s.some((x) => x[1] === 'audio-channels' && x[2] === 'auto') && s.some((x) => x[1] === 'af' && !x[2].includes('pan=')), s);
    // (The sync assistant: heard, 300 ms, spotted.)
    n = await mark(); await p.evaluate(() => document.querySelector('.sheet [data-act="sync-heard"]').click()); await p.waitForTimeout(320);
    const mid = await p.evaluate(() => ({ heard: document.querySelector('.sheet [data-act="sync-heard"]').disabled, running: document.querySelector('.sheet .kt-sync').dataset.running }));
    await p.evaluate(() => document.querySelector('.sheet [data-act="sync-spotted"]').click()); await p.waitForTimeout(150);
    s = await since(n); const d = s.filter((x) => x[1] === 'audio-delay').map((x) => Number(x[2])).pop();
    ok(`${tag}: sync assistant: heard → counting (that button off), spotted → the delay applied (~+0.3 s)`, mid.heard && mid.running === 'true' && d > 0.25 && d < 0.8, { mid, d });
    await p.evaluate(() => document.querySelector('.sheet .kt-delay-default').click()); await p.waitForTimeout(100);
    const def = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player')).audioDelay);
    ok(`${tag}: «Set as default» keeps the delay as the setting`, Math.abs(def - d) < 0.011, { def, d });
    n = await mark(); await p.evaluate(() => document.querySelector('.sheet .kt-audio-add').click()); await p.waitForTimeout(300);
    s = await since(n); const mem = await p.evaluate(() => Object.entries(localStorage).filter(([k]) => /player\.memory/.test(k)).map(([, v]) => Object.values(JSON.parse(v))).flat().find((m) => m.extAudio));
    ok(`${tag}: an audio file: picked by place, added and chosen, remembered for this video`, s.some((x) => x[0] === 'cmd' && x[1] === 'audio-add' && x[2] === '/storage/emulated/0/Download/Show 04 [English dub].mka' && x[3] === 'select') && mem?.extAudioOn === '/storage/emulated/0/Download/Show 04 [English dub].mka', { s, mem });
    await p.evaluate(() => document.querySelector('.sheet .sheet-head button[data-icon="close"]')?.click()); await p.waitForTimeout(300);
    // ---- the picture menu's engine rows
    await p.waitForFunction(() => !document.querySelector('.sheet'), null, { timeout: 4000 }).catch(() => undefined);
    await p.evaluate(() => { document.querySelector('.kt-player')?.classList.remove('hide-ui'); document.querySelector('.kt-player button[data-icon="more"]')?.click(); }); await p.waitForSelector('.sheet .dest-row', { timeout: 6000 }).catch(() => undefined);
    await p.evaluate(() => document.querySelector('.sheet .dest-row')?.click()); await p.waitForSelector('.sheet .kt-engine-video [data-row="deband"]', { timeout: 6000 }).catch(() => undefined);
    const ev = await p.evaluate(() => ({ deband: [...document.querySelectorAll('.sheet [data-row="deband"] .chip')].map((b) => b.dataset.v), a4k: [...document.querySelectorAll('.sheet [data-row="anime4k"] .chip')].map((b) => b.dataset.v), tiers: [...document.querySelectorAll('.sheet [data-row="anime4kTier"] .chip')].map((b) => b.dataset.v) }));
    ok(`${tag}: the picture menu: debanding (none, CPU, GPU), Anime4K's modes and the phone's three sizes`, ev.deband.join() === 'none,cpu,gpu' && ev.a4k.join() === 'off,A,B,C,AA,BB,CA' && ev.tiers.join() === 'light,fast,high', ev);
    n = await mark(); await p.evaluate(() => document.querySelector('.sheet [data-row="deband"] [data-v="gpu"]').click()); await p.waitForTimeout(200);
    s = await since(n); const sl = await p.evaluate(() => !document.querySelector('.sheet .kt-deband-sliders').hidden && document.querySelectorAll('.sheet .kt-deband-sliders input[type=range]').length);
    ok(`${tag}: GPU debanding live: deband=yes, its four strength sliders`, s.some((x) => x[1] === 'deband' && x[2] === 'yes') && sl === 4, { s, sl });
    n = await mark(); await p.evaluate(() => document.querySelector('.sheet [data-row="deband"] [data-v="cpu"]').click()); await p.waitForTimeout(200);
    s = await since(n); ok(`${tag}: CPU debanding live: the gradfun filter`, s.some((x) => x[0] === 'cmd' && x[1] === 'vf' && x[2] === 'add' && x[3] === '@deband:gradfun=radius=12'), s);
    n = await mark(); await p.evaluate(() => document.querySelector('.sheet [data-row="anime4k"] [data-v="A"]').click()); await p.waitForTimeout(300);
    s = await since(n); ok(`${tag}: Anime4K A live: glsl-shaders from the pack's folder`, s.some((x) => x[1] === 'glsl-shaders' && x[2].startsWith('/data/packs/shaders/files/Anime4K_Clamp_Highlights.glsl:')), s);
    await p.evaluate(() => document.querySelector('.sheet [data-row="deband"] [data-v="gpu"]').click()); await p.waitForTimeout(150);
    await p.evaluate(() => document.querySelector('.sheet .kt-engine-video').scrollIntoView({ block: 'start' })); await shot(p, `phone-picture-engine-${lang}-${vw}x${vh}`);
    ok(`${tag}: no page errors`, !errs.length, errs);
    // ---- Settings → Player → Decoding (upright only)
    if (upright) {
      await ctx.close(); ctx = await br.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, colorScheme: 'dark' }); await ctx.addInitScript(phoneStub, [lang]);
      p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(e.message));
      await p.goto(`http://127.0.0.1:${port}/#/settings/player`); await p.waitForSelector('.kt-dec-rows', { state: 'attached', timeout: 10000 }).catch(() => undefined); await showGroup(p, 'dec'); await p.waitForTimeout(700);
      const rows = await p.evaluate(() => ({ keys: [...document.querySelectorAll('.kt-engine-rows [data-eng]')].map((e) => e.dataset.eng), boxes: [...document.querySelectorAll('.kt-engine-rows input[type=checkbox], .kt-shader-rows input[type=checkbox]')].map((i) => `${i.getAttribute('role')}/${getComputedStyle(i).appearance}`), luaRow: [...document.querySelectorAll('.kt-lua-row input[type=checkbox]')].length, gap: (() => { const hd = document.querySelector('.kt-engine-rows > h4'), r = document.querySelector('.kt-engine-rows [data-eng="mpvProfile"]'); return hd && r ? Math.round(r.getBoundingClientRect().top - hd.getBoundingClientRect().bottom) : -1; })(), deband: !!document.querySelector('.kt-dec-rows [data-dec="deband"] .pick-btn'), tone: !!document.querySelector('.kt-dec-rows [data-dec="toneMapping"]'), a4k: !!document.querySelector('.kt-shader-rows [data-shader="anime4k"]'), hdr: !!document.querySelector('.kt-shader-rows [data-shader="hdr-toys"]'), others: !!document.querySelector('.kt-shader-rows [data-shader="fsr"]') }));
      ok(`${tag}: Decoding: profile, Vulkan, codecs, input.conf, Lua; switches not check boxes`, ['mpvProfile', 'vulkan', 'codecs', 'inputConf', 'luaOn'].every((k) => rows.keys.includes(k)) && rows.boxes.length >= 3 && rows.luaRow >= 1 && rows.boxes.every((r) => r === 'switch/none') && rows.gap >= 0 && rows.gap <= 24, rows);
      ok(`${tag}: Decoding: debanding a choice of three, the HDR curve, Anime4K and hdr-toys (not the computer's other shaders)`, rows.deband && rows.tone && rows.a4k && rows.hdr && !rows.others, rows);
      await p.evaluate(() => document.querySelector('.kt-engine-rows [data-eng="mpvProfile"]').scrollIntoView({ block: 'center' })); await shot(p, `phone-settings-mpv-${lang}-390x844`);
      await p.evaluate(() => document.querySelector('.kt-shader-rows').scrollIntoView({ block: 'center' })); await shot(p, `phone-settings-shaders-${lang}-390x844`);
      await p.evaluate(() => document.querySelector('.kt-lua-rows').scrollIntoView({ block: 'center' })); await shot(p, `phone-settings-lua-${lang}-390x844`);
      await p.evaluate(() => document.querySelector('.kt-engine-rows [data-eng="codecs"]').click()); await p.waitForSelector('.sheet[data-menu="codecs"] .kt-codec', { timeout: 6000 }).catch(() => undefined);
      const cod = await p.evaluate(() => [...document.querySelectorAll('.sheet .kt-codec')].map((e) => [e.querySelector('.name').textContent, e.dataset.hw]));
      ok(`${tag}: the codec sheet lists the device's decoders, hardware marked`, cod.length === 3 && cod.some((x) => x[0] === 'H.265 (HEVC)' && x[1] === 'true'), cod);
      await p.evaluate(() => [...document.querySelectorAll('.sheet .kt-codec-filter .chip')][3].click()); await p.waitForTimeout(100);
      ok(`${tag}: «Hardware only» filters`, (await p.evaluate(() => document.querySelectorAll('.sheet .kt-codec').length)) === 1);
      await p.evaluate(() => [...document.querySelectorAll('.sheet .kt-codec-filter .chip')][0].click()); await shot(p, `phone-codecs-${lang}-390x844`);
    }
    await ctx.close();
  }

  // ---- a computer (1258 × 976): the audio popover's tools
  for (const lang of ['en', 'ar']) {
    const tag = `pc ${lang}`; const ctx = await br.newContext({ viewport: { width: 1258, height: 976 }, deviceScaleFactor: 2, colorScheme: 'dark' });
    await ctx.addInitScript(pcStub, [lang]);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForTimeout(800);
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: 'http://127.0.0.1:9/clip', name: 'Harbour Lights S01E01' } })));
    await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(2000);
    await p.mouse.move(600, 500); await p.waitForTimeout(200);
    await p.evaluate(() => (document.querySelector('.kt-player [data-ctl="audio-menu"]') ?? [...document.querySelectorAll('.kt-player button')].find((b) => /audio|صوت/i.test(b.getAttribute('aria-label') ?? '')))?.click());
    await p.waitForSelector('.pcx-audiomenu .pcx-sync', { timeout: 8000 }).catch(() => undefined);
    const has = await p.evaluate(() => ({ chips: [...document.querySelectorAll('.pcx-audiomenu .pcx-chan .pcx-chip')].map((b) => b.dataset.chan), sync: document.querySelectorAll('.pcx-audiomenu .pcx-sync-btn').length, add: !!document.querySelector('.pcx-audiomenu .kt-audio-add'), def: !!document.querySelector('.pcx-audiomenu .pcx-delay-def') }));
    ok(`${tag}: the audio popover: «Set as default», the sync assistant, the channels, an audio file`, has.chips.join() === 'auto,all,stereo,mono,swap' && has.sync === 2 && has.add && has.def, has);
    const fit = await p.evaluate(() => { const r = document.querySelector('.pcx-audiomenu')?.getBoundingClientRect(); return r ? r.bottom <= innerHeight + 1 && r.top >= -1 : false; });
    ok(`${tag}: the popover fits the window`, fit);
    await shot(p, `pc-audio-menu-${lang}-1258x976`);
    let n = (await p.evaluate(() => window.__sets.length)); await p.evaluate(() => document.querySelector('.pcx-audiomenu .pcx-chip[data-chan="swap"]').click()); await p.waitForTimeout(200);
    let s = await p.evaluate((n) => window.__sets.slice(n), n); ok(`${tag}: swap → stereo and the pan filter`, s.some((x) => x[0] === 'audio-channels' && x[1] === 'stereo') && s.some((x) => x[0] === 'af' && x[1].includes('pan=')), s);
    n = (await p.evaluate(() => window.__cmds.length)); await p.evaluate(() => document.querySelector('.pcx-audiomenu .kt-audio-add').click()); await p.waitForTimeout(400);
    const c = await p.evaluate((n) => window.__cmds.slice(n), n); ok(`${tag}: an audio file → audio-add with its place, selected`, c.some((x) => x[0] === 'audio-add' && x[1] === 'C:\\Videos\\Harbour Lights 01 [commentary].mka' && x[2] === 'select'), c);
    ok(`${tag}: no page errors`, !errs.length, errs); await ctx.close();
  }
  await br.close(); web.close();
  console.log(fails ? `rexaudioengineui: ${fails} FAILED` : 'rexaudioengineui: all passed'); process.exit(fails ? 1 : 0);
})();
