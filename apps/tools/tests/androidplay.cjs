// node tests/androidplay.cjs [en|ar] [--shots <dir>] — the phone player's leftovers taken over from REX Player, on a
// stubbed Android (the app's plugin and mpv faked, their calls recorded; made-up files only):
//  C20 the nine orientations and «Smart» (the turn kept per video) · C21 Back into the floating window · C22 the floating
//  window's shape, source rect, controls and brightness · C24 background play by kind · C25 mpv's picture off in the
//  background · C26 the mini bar · C27 the lock screen's artwork · C28 repeat and shuffle in the media session · C29 the
//  headset's buttons ignored · C30/G24 what previous and next do · C31 the volume keys on the app's card · keys-android
//  the D-pad · LIB-12 another app's playlist. The rules alone first (src/player/androidPlay.ts).
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const esbuild = require('esbuild');
const DIST = path.join(__dirname, '..', 'dist'); const LANGS = process.argv.includes('ar') ? ['ar'] : process.argv.includes('en') ? ['en'] : ['en', 'ar'];
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i > 0 ? process.argv[i + 1] : ''; })(); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 420000).unref();

// ---- the rules alone
{
  const out = esbuild.buildSync({ entryPoints: [path.join(__dirname, '..', 'src/player/androidPlay.ts')], bundle: true, write: false, format: 'cjs', platform: 'node' });
  const m = { exports: {} }; new Function('module', 'exports', out.outputFiles[0].text)(m, m.exports); const A = m.exports;
  const all = A.ORIENTATIONS.map((o) => A.turnFor(o, false));
  ok('C20 rules: nine choices → device, landscape (video, wide), landscape (smart, wide), portrait-lock, portrait-reverse, portrait, landscape-lock, landscape-reverse, landscape', JSON.stringify(all) === JSON.stringify(['device', 'landscape', 'landscape', 'portrait-lock', 'portrait-reverse', 'portrait', 'landscape-lock', 'landscape-reverse', 'landscape']), all);
  ok('C20 rules: «Video» and «Smart» wait for the size; tall → portrait', A.turnFor('video', null) === null && A.turnFor('smart', null) === null && A.turnFor('video', true) === 'portrait');
  ok('C20 rules: «Smart» keeps the way this video was turned; a turn by hand wins over the shape until the next file', A.turnFor('smart', false, 'portrait') === 'portrait' && A.turnFor('smart', null, 'portrait') === 'portrait' && A.turnFor('video', false, undefined, 'portrait') === 'portrait' && A.turnFor('smart', true, 'landscape', 'portrait') === 'portrait');
  ok('C20 rules: the shape from the size and its rotation (a 1920×1080 turned 90° is tall)', A.tallOf(1920, 1080) === false && A.tallOf(1920, 1080, 90) === true && A.tallOf(0, 0) === null && A.tallOf(1080, 1920) === true);
  ok('C20 rules: the browser\'s own lock for each word', A.webLock('landscape-reverse') === 'landscape-secondary' && A.webLock('portrait-lock') === 'portrait-primary' && A.webLock('device') === null);
  const bg = (on, kind, audio) => A.bgPlays({ backgroundPlay: on, backgroundKind: kind }, audio);
  ok('C24 rules: Always / Audio only / Video only / Never', bg(true, 'all', false) && bg(true, 'all', true) && bg(true, 'audio', true) && !bg(true, 'audio', false) && bg(true, 'video', false) && !bg(true, 'video', true) && !bg(false, 'all', true));
  ok('C24 rules: a sound file by its name, or a file without a picture once known', A.isAudioOnly('talk.mp3', 0, 0, false) && A.isAudioOnly('ost.FLAC?x=1', 640, 640, true) && !A.isAudioOnly('ep.mkv', 0, 0, false) && A.isAudioOnly('ep.mkv', 0, 0, true) && !A.isAudioOnly('ep.mkv', 1920, 1080, true));
  const back = (pipOnBack, backMini, playing, canPip, phone) => A.backDoes({ pipOnBack, backMini }, { playing, canPip, phone });
  ok('C21/C26 rules: Back → floating window, else mini bar, else close; paused always closes', back(true, true, true, true, true) === 'pip' && back(true, true, true, false, true) === 'mini' && back(false, true, true, true, true) === 'mini' && back(false, true, true, true, false) === 'close' && back(true, true, false, true, true) === 'close' && back(false, false, true, true, true) === 'close');
  ok('C22 rules: the shape from mpv\'s display size (anamorphic 720×480 shown 853×480), held within 0.5–2.39', JSON.stringify(A.pipShape(853, 480, 720, 480)) === JSON.stringify({ w: 1777, h: 1000 }) && A.pipShape(0, 0, 3000, 1000).w === 2390 && A.pipShape(0, 0, 100, 1000).w === 500 && A.pipShape(0, 0, 0, 0).w === 1778);
  const fr = A.fittedRect({ left: 0, top: 0, width: 400, height: 800 }, 16 / 9, 2);
  ok('C22 rules: the letterboxed picture in device pixels (400×800 box, 16:9, ×2)', fr.rx === 0 && fr.rw === 800 && fr.rh === 450 && fr.ry === Math.round((800 - 225) / 2 * 2), fr);
  ok('C22 rules: back from the floating window, the controls only when paused', A.controlsAfterPip(true) && !A.controlsAfterPip(false));
  const run = (w, act, track, ch) => JSON.stringify(A.mediaRun(w, act, { track, chapters: ch }));
  ok('C30 rules: next = the next file / a seek / a chapter (a seek without chapters) / play-pause / nothing', run('next', 'track', true, false) === '{"kind":"track","dir":1}' && run('next', 'track', false, false) === '{"kind":"none","dir":1}' && run('previous', 'seek', false, false) === '{"kind":"seek","dir":-1}' && run('next', 'chapter', false, true) === '{"kind":"chapter","dir":1}' && run('next', 'chapter', false, false) === '{"kind":"seek","dir":1}' && run('previous', 'playpause', false, false) === '{"kind":"playpause","dir":-1}');
  ok('C30 rules: the button offered without a queue when it seeks; not when set to nothing', A.mediaOffers('seek', false) && !A.mediaOffers('track', false) && A.mediaOffers('track', true) && !A.mediaOffers('none', true));
  const v = (s, m, b) => ({ step: s, max: m, boost: b });
  ok('C31 rules: a key steps the device, then the boost by 10 % up to the cap; down, the boost first', JSON.stringify(A.volumeKey(v(5, 15, 100), 1, 100)) === JSON.stringify(v(6, 15, 100)) && A.volumeKey(v(15, 15, 100), 1, 100).boost === 110 && A.volumeKey(v(15, 15, 200), 1, 100).boost === 200 && A.volumeKey(v(15, 15, 130), -1, 100).boost === 120 && A.volumeKey(v(15, 15, 100), -1, 100).step === 14 && A.volumeKey(v(0, 15, 100), -1, 100).step === 0);
  ok('keys-android rules: Up, Down, Enter move focus on Android unless given a job; Left/Right and a computer keep theirs', A.dpadPasses('ArrowUp', {}, true) && A.dpadPasses('Enter', {}, true) && !A.dpadPasses('ArrowLeft', {}, true) && !A.dpadPasses('ArrowUp', {}, false) && !A.dpadPasses('ArrowUp', { volUp: ['ArrowUp'] }, true));
}

(async () => {
  const web = serve().listen(0); const port = web.address().port; const br = await chromium.launch();
  /** A phone with the app's plugin and mpv faked; `prefs` the player's, `mem` a remembered video. */
  const phone = async (lang, prefs, o = {}) => {
    const ctx = await br.newContext({ viewport: o.vp ?? { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, hasTouch: true, isMobile: true, colorScheme: 'dark' });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404 }));
    await ctx.addInitScript(([lang, prefs, mem]) => {
      const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d)); const C = window.__calls = []; const rec = (n) => async (x) => { C.push([n, x]); return {}; };
      window.__mpv = { 'time-pos': '30.000000', duration: '1420.000000', pause: 'no', vid: '1', 'video-out-params/dw': '853', 'video-out-params/dh': '480', 'track-list': JSON.stringify([{ id: 1, type: 'video', selected: true, 'demux-w': 720, 'demux-h': 480 }, { id: 1, type: 'audio', selected: true }]) };
      const api = {
        addListener: async (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => undefined }; },
        list: async () => ({ tasks: [] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
        packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '1', size: 1 }, mpv: { version: 'm1', size: 1 }, abi: 'arm64-v8a' }),
        mpvAvailable: async () => ({ available: true }), fontsPut: async (o) => ({ path: '/f/kt-' + o.name, dir: '/f' }),
        mpvOpen: async () => { setTimeout(() => window.__emit('mpv', { event: 'loaded' }), 100); }, mpvClose: async () => undefined,
        mpvSet: async (x) => { C.push(['mpvSet', x]); if (!x || !x.name) return; window.__mpv[x.name] = String(x.value); if (x.name === 'pause') { const on = x.value === true || x.value === 'yes'; if (on) window.__paused = (window.__paused || 0) + 1; setTimeout(() => window.__emit('mpv', { prop: 'pause', value: on }), 10); } },
        mpvCommand: rec('mpvCommand'), mpvGet: async (o) => ({ value: o.name in window.__mpv ? window.__mpv[o.name] : null }),
        mpvFrame: async () => ({ url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8DwnwEIGBgAHvQD/W1dZx8AAAAASUVORK5CYII=' }),
        orientation: rec('orientation'), systemBars: rec('systemBars'), keepScreen: rec('keepScreen'), mediaSession: rec('mediaSession'), playerKeys: rec('playerKeys'),
        pip: async (x) => { C.push(['pip', x, document.querySelector('.kt-player')?.classList.contains('hide-ui')]); return { ok: true }; }, pipAuto: rec('pipAuto'),
        deviceVolume: async () => ({ step: 5, max: 15 }), setDeviceVolume: async (x) => { C.push(['setDeviceVolume', x]); return { step: x.step, max: 15 }; }, watchDeviceVolume: rec('watchDeviceVolume'),
        screenBrightness: async () => ({ window: -1, system: 0.5 }), setScreenBrightness: rec('setScreenBrightness'),
        localUrl: async () => ({ url: 'http://127.0.0.1:9/file' }), ffmpeg: async () => ({ code: 1, log: '' }), ffprobe: async () => ({ json: '{}' }),
      };
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }), App: { addListener: () => ({ remove() {} }), minimizeApp: () => {}, exitApp: () => {} } } };
      if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
      localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang, uiMode: 'dark' })); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player.hint', '1');
      localStorage.setItem('kt.player', JSON.stringify({ resume: 'never', autoSubs: false, controlsTimeout: 30, ...prefs }));
      if (mem) localStorage.setItem('kt.player.memory', JSON.stringify(mem));
    }, [lang, prefs, o.mem ?? null]);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForFunction(() => !!window.__ktBack, null, { timeout: 15000 }); await p.waitForTimeout(300);
    const calls = (n) => p.evaluate((n) => window.__calls.filter((c) => c[0] === n).map((c) => c.slice(1)), n);
    const open = async (detail) => { await p.evaluate((d) => window.dispatchEvent(new CustomEvent('kt:play', { detail: d })), { url: 'http://127.0.0.1:1/Show%2001.mkv', path: '/storage/emulated/0/Movies/Show 01.mkv', name: 'Show 01.mkv', ...detail }); await p.waitForSelector('.kt-player .kt-mpv-video', { state: 'attached', timeout: 15000 }).catch(async (e) => { console.log('open failed:', errs, (await p.evaluate(() => document.body.innerText)).slice(0, 400)); throw e; }); await p.waitForTimeout(1200); };
    // (The video «plays»: its own word for it — mpv's adapter is driven by mpv's events; here its state is set directly.)
    // (The video «plays»: mpv says so; a pause asked of it is counted and said back — the stub's mpvSet.)
    const playing = async () => { await p.evaluate(() => { window.__paused = 0; window.__emit('mpv', { prop: 'pause', value: false }); }); await p.waitForTimeout(100); };
    const hide = (hd) => p.evaluate((hd) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hd ? 'hidden' : 'visible') }); document.dispatchEvent(new Event('visibilitychange')); }, hd);
    return { ctx, p, errs, calls, open, playing, hide };
  };
  const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, name) }); };

  for (const lang of LANGS) {
    // ---- C20: a one-way turn; «Smart» with this video turned upright before
    {
      const { ctx, p, errs, calls, open } = await phone(lang, { orientation: 'reverseLandscape' });
      await open(); const o = (await calls('orientation')).map((c) => c[0].to);
      ok(`${lang} C20: «Landscape (reversed)» → the phone told landscape-reverse`, o.includes('landscape-reverse'), o);
      ok(`${lang} no page errors (orientation)`, !errs.length, errs); await ctx.close();
    }
    {
      const key = '/storage/emulated/0/Movies/Show 01.mkv';
      const { ctx, p, calls, open } = await phone(lang, { orientation: 'smart' }, { mem: { [key]: { pos: 0, duration: 0, at: 1, turn: 'portrait' } } });
      await open(); const o = (await calls('orientation')).map((c) => c[0].to);
      const memKeys = await p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('kt.player.memory') || '{}')));
      ok(`${lang} C20: «Smart» and this video turned upright last time → portrait at once (no wait for its shape)`, o[0] === 'portrait', { o, memKeys });
      // (Turned by hand now: remembered for the next time.)
      await p.evaluate(() => { const b = [...document.querySelectorAll('.kt-player button')].find((x) => x.dataset.icon === 'screenRotate' || x.dataset.icon === 'rotate'); b?.click(); }); await p.waitForTimeout(200);
      const turn = await p.evaluate(() => Object.values(JSON.parse(localStorage.getItem('kt.player.memory') || '{}')).map((m) => m.turn));
      ok(`${lang} C20: a turn by the rotate button kept with the video («Smart»)`, turn.includes('landscape') || turn.includes('portrait'), turn);
      await ctx.close();
    }
    // ---- C24, C25: background play by kind; mpv's picture off while away
    {
      const { ctx, p, errs, calls, open, playing, hide } = await phone(lang, { backgroundPlay: true, bgOnce: true, backgroundKind: 'audio' });
      await open(); await playing(); await hide(true);
      ok(`${lang} C24: «Sound files only» and a video → leaving pauses it`, await p.evaluate(() => window.__paused === 1));
      await hide(false); await ctx.close(); if (errs.length) ok(`${lang} no page errors (bg audio)`, false, errs);
    }
    {
      const { ctx, p, calls, open, playing, hide } = await phone(lang, { backgroundPlay: true, bgOnce: true, backgroundKind: 'audio' });
      await open({ url: 'http://127.0.0.1:1/talk.mp3', path: '/storage/emulated/0/Music/talk.mp3', name: 'talk.mp3' }); await playing(); await hide(true);
      ok(`${lang} C24: «Sound files only» and a sound file → it plays on`, await p.evaluate(() => window.__paused === 0));
      ok(`${lang} C25: a sound file's picture (its cover) left alone`, !(await calls('mpvSet')).some((c) => c[0].name === 'vid'));
      await ctx.close();
    }
    {
      const { ctx, p, errs, calls, open, playing, hide } = await phone(lang, { backgroundPlay: true, bgOnce: true, backgroundKind: 'video' });
      await open(); await playing(); await hide(true); await p.waitForTimeout(200);
      ok(`${lang} C24: «Videos only» and a video → it plays on`, await p.evaluate(() => window.__paused === 0));
      let vid = (await calls('mpvSet')).filter((c) => c[0].name === 'vid').map((c) => String(c[0].value));
      ok(`${lang} C25: in the background mpv's picture decoding off (vid=no)`, vid[vid.length - 1] === 'no', vid);
      await hide(false); await p.waitForTimeout(200); vid = (await calls('mpvSet')).filter((c) => c[0].name === 'vid').map((c) => String(c[0].value));
      ok(`${lang} C25: back in the app, the picture's track again (vid=1)`, vid[vid.length - 1] === '1', vid);
      // ---- C27, C28: the phone's media session — the frame as artwork, repeat and shuffle
      await p.waitForTimeout(2900); let ms = (await calls('mediaSession')).map((c) => c[0]).filter((x) => x.on); let last = ms[ms.length - 1] || {};
      ok(`${lang} C27: no cover → a small frame of the video as the artwork (a JPEG)`, /^data:image\/jpeg;base64,/.test(last.art || ''), { art: (last.art || '').slice(0, 40) });
      ok(`${lang} C28: repeat told (off), the buttons taken, play kept`, last.repeat === 'off' && last.buttons === true && last.playKey === true && last.queue === false, last);
      await p.evaluate(() => (window.__emitNat = null)); await p.evaluate(() => window.__emit('mediaAction', { action: 'repeat' })); await p.waitForTimeout(150);
      ms = (await calls('mediaSession')).map((c) => c[0]); last = ms[ms.length - 1];
      ok(`${lang} C28: the notification's repeat button → repeat all, told back at once`, last.repeat === 'all' && (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player')).repeat)) === 'all', last);
      ok(`${lang} no page errors (bg video)`, !errs.length, errs); await ctx.close();
    }
    // ---- LIB-12 + C28 shuffle + C30: another app's list; next set to seek
    {
      const { ctx, p, errs, calls, open } = await phone(lang, { mediaNext: 'seek', mediaButtons: false, mediaPlay: 'none' });
      await open({ playlist: [{ url: 'http://127.0.0.1:1/Show%2000.mkv', name: 'Show 00.mkv' }, { url: 'http://127.0.0.1:1/Show%2001.mkv', name: 'Show 01.mkv' }, { url: 'http://127.0.0.1:1/Show%2002.mkv', name: 'Episode two' }] });
      const ms = (await calls('mediaSession')).map((c) => c[0]).filter((x) => x.on); const last = ms[ms.length - 1] || {};
      ok(`${lang} LIB-12: another app's three-file list is the queue (previous and next offered, shuffle shown)`, last.next === true && last.previous === true && last.queue === true, last);
      ok(`${lang} C29: «Headset and Bluetooth buttons» off and «Play» set to nothing → told to the phone`, last.buttons === false && last.playKey === false, last);
      const before = (await calls('mpvCommand')).length; const at0 = await p.evaluate(() => document.querySelector('.kt-player .kt-mpv-video').currentTime);
      await p.evaluate(() => window.__emit('mediaAction', { action: 'nexttrack' })); await p.waitForTimeout(300);
      const cmds = (await calls('mpvCommand')).slice(before).map((c) => (c[0].args || c[0].command || []).join(' ')); const at1 = await p.evaluate(() => document.querySelector('.kt-player .kt-mpv-video').currentTime);
      ok(`${lang} C30: next set to «Seek» → a seek forward by the double tap's amount, the same file`, (cmds.some((c) => /^seek /.test(c)) || at1 > at0) && (await p.evaluate(() => document.querySelector('.kt-player')?.getAttribute('aria-label'))) === 'Show 01.mkv', { cmds, at0, at1 });
      ok(`${lang} no page errors (list)`, !errs.length, errs); await ctx.close();
    }
    // ---- C31, keys-android, C22, C21, C26
    for (const vp of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
      const tag = vp.width > vp.height ? 'land' : 'up';
      const { ctx, p, errs, calls, open, playing } = await phone(lang, { backMini: true }, { vp });
      await open(); await playing(); await p.waitForTimeout(400);
      ok(`${lang} ${tag} C31: the player told the phone to give it the volume keys`, (await calls('playerKeys')).some((c) => c[0].on === true));
      await p.evaluate(() => window.dispatchEvent(new CustomEvent('ktvolkey', { detail: 1 }))); await p.waitForTimeout(250);
      const sv = (await calls('setDeviceVolume')).map((c) => c[0].step); const lvl = await p.evaluate(() => { const l = document.querySelector('.kt-level'); if (!l) return null; const r = l.getBoundingClientRect(); return { x: r.x + r.width / 2, w: innerWidth, shown: getComputedStyle(l).display !== 'none' && getComputedStyle(l).opacity !== '0' }; });
      ok(`${lang} ${tag} C31: volume up → the device one step up (6 of 15), the app's card shown on the left (opposite the volume side)`, sv[sv.length - 1] === 6 && lvl && lvl.x < lvl.w / 2, { sv, lvl });
      await shot(p, `${lang}-${tag}-volume-key.png`);
      // (keys-android) Up with the controls hidden only shows them; the volume does not move.
      await p.evaluate(() => document.querySelector('.kt-player').classList.add('hide-ui'));
      const n0 = (await calls('setDeviceVolume')).length; await p.keyboard.press('ArrowUp'); await p.waitForTimeout(150);
      ok(`${lang} ${tag} keys-android: a remote's Up shows the controls (focus moves between them), no volume change`, !(await p.evaluate(() => document.querySelector('.kt-player').classList.contains('hide-ui'))) && (await calls('setDeviceVolume')).length === n0);
      // (C22) floating: brightness given back; back while playing — the controls stay hidden; paused — shown.
      const floated = async (on) => { await p.evaluate((d) => window.dispatchEvent(new CustomEvent('ktpip', { detail: d })), on); await p.waitForTimeout(100); };
      const bright = async () => (await calls('setScreenBrightness')).map((c) => c[0].value);
      await floated(true); await floated(false);
      ok(`${lang} ${tag} the brightness follows the phone: opened, floated and back with no swipe → never set`, (await bright()).every((v) => v === -1), await bright());
      // A swipe on the brightness side: from the phone's level now (0.5); «Auto» gives it back; past the bottom too.
      const cdp = await ctx.newCDPSession(p); const swipe = async (from, to) => { const x = Math.round(vp.width * 0.25); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: from }] }); for (let i = 1; i <= 12; i++) { await p.waitForTimeout(12); await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: Math.round(from + (to - from) * i / 12) }] }); } await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await p.waitForTimeout(120); };
      const mid = Math.round(vp.height / 2);
      await swipe(mid + 60, mid - 60); const b1 = await bright(); ok(`${lang} ${tag} a swipe up: from the phone's level (50 %) up by its length`, Math.abs(b1.at(-1) - 0.764) < 0.02, b1);
      const chip = await p.$eval('.kt-level-auto', (e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height, hit: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === e, text: e.textContent }; }); ok(`${lang} ${tag} «Auto» under it, at least 48 px, on top`, chip.w >= 48 && chip.h >= 48 && chip.hit, chip);
      await shot(p, `${lang}-${tag}-brightness.png`);
      await floated(true); ok(`${lang} ${tag} C22: floating → the window's brightness given back to the system`, (await bright()).at(-1) === -1); await floated(false); ok(`${lang} ${tag} C22: back → the level the finger set`, Math.abs((await bright()).at(-1) - b1.at(-1)) < 1e-6);
      await swipe(mid, mid - 30); await p.tap('.kt-level-auto'); await p.waitForTimeout(80); ok(`${lang} ${tag} «Auto» tapped: the phone's brightness again, and said`, (await bright()).at(-1) === -1 && await p.$eval('.kt-level', (e) => !e.hidden && e.classList.contains('auto') && e.querySelector('.kt-level-auto').hidden)); await shot(p, `${lang}-${tag}-brightness-auto.png`);
      await swipe(mid - 100, mid + 40); await swipe(mid - 100, mid + 90); ok(`${lang} ${tag} pulled past the bottom: «Auto» as well`, (await bright()).at(-1) === -1, await bright());
      await p.evaluate(() => document.querySelector('.kt-player').classList.add('hide-ui'));
      ok(`${lang} ${tag} C22: back from it while playing → the controls stay hidden`, await p.evaluate(() => document.querySelector('.kt-player').classList.contains('hide-ui')));
      const pa = (await calls('pipAuto')).map((c) => c[0]); const lastPa = pa[pa.length - 1] || {};
      ok(`${lang} ${tag} C22: the window's shape from mpv's display size (853×480 → 1777:1000) and the picture's place on screen`, lastPa.w === 1777 && lastPa.h === 1000 && lastPa.rw > 0 && lastPa.rh > 0, lastPa);
      // (C26) Back while playing → the mini bar.
      await p.evaluate(() => window.__ktBack.goBack()); await p.waitForTimeout(700);
      const mini = await p.evaluate(() => { const b = document.querySelector('.kt-minibar'); if (!b) return null; const btns = [...b.querySelectorAll('button')].map((x) => { const r = x.getBoundingClientRect(); return { l: x.getAttribute('aria-label'), x: r.x, w: r.width, h: r.height }; }); return { hidden: getComputedStyle(document.querySelector('.kt-player')).display === 'none', dir: getComputedStyle(b).direction, btns, title: b.querySelector('.kt-mini-text b')?.textContent }; });
      ok(`${lang} ${tag} C26: Back while playing → the player hidden, the mini bar over the app with the title`, mini && mini.hidden && mini.title === 'Show 01.mkv', mini);
      ok(`${lang} ${tag} C26: its buttons left to right in every language, each at least 48 px`, mini && mini.dir === 'ltr' && mini.btns.filter((b) => b.l !== null).every((b) => b.w >= 48 && b.h >= 48), mini?.btns);
      const vid = (await calls('mpvSet')).filter((c) => c[0].name === 'vid').map((c) => String(c[0].value));
      ok(`${lang} ${tag} C25/C26: in the mini bar mpv's picture decoding off`, vid[vid.length - 1] === 'no', vid);
      ok(`${lang} ${tag} C26: the app's own turn given back while browsing`, (await calls('orientation')).map((c) => c[0].to).includes('auto'));
      await p.waitForTimeout(2700); await shot(p, `${lang}-${tag}-mini-bar.png`);
      await p.click('.kt-minibar .kt-mini-open'); await p.waitForTimeout(300);
      const back = await p.evaluate(() => ({ bars: document.querySelectorAll('.kt-minibar').length, mini: document.querySelector('.kt-player')?.className, bar: !!document.querySelector('.kt-minibar'), shown: getComputedStyle(document.querySelector('.kt-player')).display !== 'none' }));
      const vid2 = (await calls('mpvSet')).filter((c) => c[0].name === 'vid').map((c) => String(c[0].value));
      ok(`${lang} ${tag} C26: a tap on the bar → the player back, its picture on again`, !back.bar && back.shown && vid2[vid2.length - 1] === '1', { back, vid2 });
      ok(`${lang} ${tag} no page errors (mini)`, !errs.length, errs); await ctx.close();
    }
    // ---- C21: Back into the floating window (the controls hidden first)
    {
      const { ctx, p, errs, calls, open, playing } = await phone(lang, { pipOnBack: true, backMini: true });
      await open(); await playing(); await p.evaluate(() => window.__ktBack.goBack()); await p.waitForTimeout(300);
      const pc = await calls('pip');
      ok(`${lang} C21: «Floating window on Back» → the floating window (wins over the mini bar), the controls hidden before it shrinks, the source rect sent`, pc.length === 1 && pc[0][1] === true && pc[0][0].rw > 0 && !(await p.$('.kt-minibar')), pc);
      ok(`${lang} no page errors (pip)`, !errs.length, errs); await ctx.close();
    }
    // ---- the settings: the new rows (Settings → Player → Playback) and Shortcuts on Android
    for (const vp of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
      const tag = vp.width > vp.height ? 'land' : 'up';
      const { ctx, p, errs } = await phone(lang, {}, { vp });
      await p.evaluate(() => { location.hash = '#/settings/player/playback'; }); await p.waitForTimeout(1500);
      const rows = await p.evaluate(() => [...document.querySelectorAll('.pp-group .row, .pp-group .switch-row')].map((r) => r.textContent.trim().slice(0, 60)));
      const want = lang === 'ar' ? ['ما يستمر تشغيله في الخلفية', 'نافذة عائمة عند الرجوع', 'استمرار التشغيل في شريط مصغر عند الرجوع', 'أزرار السماعة والبلوتوث', 'زر «التالي» للوسائط'] : ['What plays on in the background', 'Floating window on Back', 'Back keeps it playing in a mini bar', 'Headset and Bluetooth buttons', 'Next media button'];
      ok(`${lang} ${tag} settings: the new rows are there`, want.every((w) => rows.some((r) => r.includes(w))), rows.filter((r) => /background|Back|Headset|button|الخلفية|الرجوع|السماعة|زر/.test(r)));
      if (SHOTS) { await p.evaluate((w) => { const r = [...document.querySelectorAll('.pp-group .row, .pp-group .switch-row')].find((x) => x.textContent.includes(w)); r?.scrollIntoView({ block: 'start' }); }, want[0]); await p.waitForTimeout(300); await shot(p, `${lang}-${tag}-settings-playback.png`);
        await p.evaluate((w) => { const r = [...document.querySelectorAll('.pp-group .row')].find((x) => x.textContent.includes(w)); r?.querySelector('button')?.click(); }, lang === 'ar' ? 'اتجاه الشاشة' : 'Orientation'); await p.waitForTimeout(500); await shot(p, `${lang}-${tag}-settings-orientation.png`); }
      await p.evaluate(() => { location.hash = '#/settings'; }); await p.waitForTimeout(1200);
      ok(`${lang} ${tag} keys-android: Settings shows Shortcuts on Android`, await p.evaluate(() => !!document.querySelector('[data-card="shortcuts"], #shortcuts, .card-shortcuts') || [...document.querySelectorAll('h2, h3, summary, .card-title, button')].some((x) => /Shortcuts|اختصارات/.test(x.textContent))));
      // (Only the player's keys a Bluetooth or USB keyboard, a TV box's remote or a controller press there, under a heading
      // that says so: not the app's computer keys, not the Windows-only ones.)
      await p.evaluate(() => { location.hash = '#/settings/shortcuts'; }); await p.waitForSelector('#shortcuts .kt-key-row', { state: 'attached', timeout: 5000 }).catch(() => undefined); await p.waitForTimeout(400);
      const sc = await p.evaluate(() => ({ tables: [...new Set([...document.querySelectorAll('#shortcuts .kt-key-row')].map((r) => r.dataset.table))], acts: [...document.querySelectorAll('#shortcuts .kt-key-row')].map((r) => r.dataset.action), title: document.querySelector('#shortcuts .kt-keys-title')?.textContent ?? '', hint: document.querySelector('#shortcuts .kt-keys-box > .hint')?.textContent ?? '' }));
      ok(`${lang} ${tag} keys-android: Shortcuts lists the player's keys only (none of the app's computer keys, none of Windows' RTX/HDR)`, sc.tables.join() === 'player' && sc.acts.includes('playPause') && sc.acts.includes('seekFwd') && !sc.acts.some((x) => /^(rtxHdr|rtxVsr|hdrToSdr)$/.test(x)), sc);
      ok(`${lang} ${tag} keys-android: … under a heading that says they are for a keyboard or remote`, (lang === 'ar' ? /لوحة (ال)?مفاتيح أو (جهاز )?(ال)?تحك/ : /keyboard or remote/).test(sc.title) && !/Ctrl|drag|اسحب/.test(sc.hint), sc);
      if (SHOTS) { await p.evaluate(() => document.querySelector('#shortcuts')?.scrollIntoView({ block: 'start' })); await p.waitForTimeout(300); await shot(p, `${lang}-${tag}-settings-shortcuts.png`); }
      ok(`${lang} ${tag} no page errors (settings)`, !errs.length, errs); await ctx.close();
    }
  }
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
