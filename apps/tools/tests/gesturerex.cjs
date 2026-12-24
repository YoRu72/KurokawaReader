// node tests/gesturerex.cjs — the phone player's touches ported from another player, on a stubbed phone (mpv faked, real
// touches through the browser): G1 a tap shows/hides the controls as it lifts (off: after the double-tap window); G2 one
// tap on a side seeks at once; G3 «mpv key» sends MBTN_LEFT_DBL; G4 no double-tap total at the end; G5 the capsule and
// «time at the top» looks; G6 the hold turned off; G7 a swiped held speed kept per video (a plain hold keeps nothing);
// G8 the locked speed's chip and its reset; G9 no pill while held; G17 the grabbed subtitle boxed in mpv and put back;
// G18 a haptic as it is grabbed; G20 the drag held on screen; G21 the drag switched off; G22 «drag the subtitle» once;
// G23 a tap on the picture with a menu open closes it (gestures through the shade); G25 the level bar widening;
// C32 Slide to unlock left to right in Arabic. Made-up names only; nothing reached.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist');
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 420000).unref();

async function open(br, port, lang, prefs) {
  const ctx = await br.newContext({ viewport: { width: 412, height: 900 }, hasTouch: true, isMobile: true, colorScheme: 'dark' });
  await ctx.addInitScript(([lang, prefs]) => {
    const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d)); window.__sets = []; window.__cmds = []; window.__haptics = [];
    window.__mpv = { 'time-pos': '600.000000', duration: '1420.000000', pause: 'no', sid: '1', 'secondary-sid': 'no', 'sub-text': 'A made-up line', 'sub-pos': '100', 'sub-scale': '1', 'current-tracks/sub/codec': 'subrip', 'sub-start': '599', 'sub-border-style': 'outline-and-shadow', 'sub-back-color': '#00000000', 'sub-shadow-offset': '0',
      'track-list': JSON.stringify([{ id: 1, type: 'video', selected: true }, { id: 1, type: 'audio', lang: 'jpn', selected: true }, { id: 1, type: 'sub', lang: 'eng', codec: 'subrip', selected: true }]) };
    const task = { id: 't1', kind: 'http', name: 'Made Up 04.mkv', source: { url: 'https://x/f.mkv' }, dir: '/sdcard/Download', state: 'done', done: 100, total: 100, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'Made Up 04.mkv', size: 100, done: 100, priority: 1 }], addedAt: Date.now(), engine: 'native' };
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: new Proxy({
      addListener: async (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => undefined }; },
      list: async () => ({ tasks: [task] }), defaultDir: async () => ({ dir: '/sdcard/Download' }),
      packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '1', size: 1 }, mpv: { version: 'm1', size: 1 }, abi: 'arm64-v8a' }),
      mpvAvailable: async () => ({ available: true }), fontsPut: async (o) => ({ path: '/f/kt-' + o.name, dir: '/f' }),
      mpvOpen: async () => { setTimeout(() => { window.__emit('mpv', { event: 'loaded' }); window.__emit('mpv', { prop: 'duration', value: 1420 }); window.__emit('mpv', { prop: 'pause', value: false }); window.__emit('mpv', { prop: 'sid', value: 1 }); }, 100); }, mpvClose: async () => undefined,
      mpvSet: async (o) => { window.__sets.push([o.name, o.value]); window.__mpv[o.name] = o.value; if (o.name === 'pause') setTimeout(() => window.__emit('mpv', { prop: 'pause', value: o.value === 'yes' }), 10); },
      mpvCommand: async (o) => { const a = o.args || o.command || []; window.__cmds.push(a); if (a[0] === 'seek') { const now = Number(window.__mpv['time-pos']); const to = /absolute/.test(a[2] || '') ? Number(a[1]) : now + Number(a[1]); window.__mpv['time-pos'] = String(to); setTimeout(() => { window.__emit('mpv', { prop: 'time-pos', value: to }); window.__emit('mpv', { event: 'restart' }); }, 20); } },
      mpvGet: async (o) => ({ value: o.name in window.__mpv ? window.__mpv[o.name] : null }),
      haptic: async (o) => { window.__haptics.push(o.kind); },
      localUrl: async () => ({ url: 'http://127.0.0.1:9/file' }), ffmpeg: async () => ({ code: 1, log: '' }), ffprobe: async () => ({ json: '{}' }),
    }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) } };
    if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
    localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang, uiMode: 'dark', playerPauseOverlay: false })); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now()));
    localStorage.setItem('kt.player', JSON.stringify(prefs));
  }, [lang, prefs]);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForSelector('.task-card', { timeout: 15000 });
  await p.evaluate(() => document.querySelector('.task-card button[aria-label]')?.click());
  await p.waitForTimeout(300); if (await p.$('.get-card')) await p.click('.get-card .btn.primary');
  await p.waitForSelector('.kt-mpv-video', { state: 'attached', timeout: 15000 }); await p.waitForTimeout(1500);
  const cdp = await ctx.newCDPSession(p);
  const pt = (x, y) => [{ x, y, id: 1 }];
  const T = {
    p, ctx, errs, cdp,
    down: (x, y) => cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(x, y) }),
    move: (x, y) => cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(x, y) }),
    up: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }),
    async tap(x, y) { await T.down(x, y); await p.waitForTimeout(40); await T.up(); },
    async drag(x0, y0, x1, y1, steps = 8) { await T.down(x0, y0); for (let i = 1; i <= steps; i++) { await T.move(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps); await p.waitForTimeout(25); } },
    hidden: () => p.evaluate(() => document.querySelector('.kt-player').classList.contains('hide-ui')),
    rate: () => p.evaluate(() => document.querySelector('.kt-mpv-video').playbackRate),
    stage: () => p.$eval('.kt-stage', (e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; }),
    reset: () => p.evaluate(() => { window.__sets.length = 0; window.__cmds.length = 0; window.__haptics.length = 0; }),
    log: () => p.evaluate(() => ({ sets: window.__sets.slice(), cmds: window.__cmds.slice(), haptics: window.__haptics.slice() })),
  };
  return T;
}

(async () => {
  const web = serve().listen(0); const port = web.address().port; const br = await chromium.launch();
  // ---- the defaults (English)
  {
    const T = await open(br, port, 'en', { subDragOn: true }); const { p } = T; const s = await T.stage(); const cx = s.l + s.w / 2, cy = s.t + s.h * 0.38;
    // G1: one tap, the controls at once.
    const h0 = await T.hidden(); await T.tap(cx, cy); await p.waitForTimeout(60); const h1 = await T.hidden();
    ok('G1: a tap shows/hides the controls as the finger lifts (no 0.3 s wait)', h1 !== h0, [h0, h1]);
    await p.waitForTimeout(500);
    // G5 + G1: a double tap on the right — the capsule, +10s; the controls as they were.
    const hb = await T.hidden(); await T.reset(); const rx = s.l + s.w * 0.9;
    await T.tap(rx, cy); await p.waitForTimeout(90); await T.tap(rx, cy); await p.waitForTimeout(120);
    const cap = await p.evaluate(() => { const d = document.querySelector('.kt-dtap'); const c = d?.querySelector('.kt-dtap-cap'); return { shown: !!d && !d.hidden, cap: !!c, text: c?.textContent ?? '', dir: c?.getAttribute('dir'), chev: c?.querySelectorAll('svg').length ?? 0 }; });
    ok('G5: the capsule with «+10s» and its chevron (left to right)', cap.shown && cap.cap && cap.text === '+10s' && cap.dir === 'ltr' && cap.chev >= 1, cap);
    ok('G1: after the double tap the controls are as they were', (await T.hidden()) === hb);
    await T.tap(rx, cy); await p.waitForTimeout(60);
    const cap2 = await p.$eval('.kt-dtap-cap', (c) => ({ text: c.textContent, runs: c.querySelectorAll('svg.run').length }));
    ok('G5: a third tap adds up (+20s), a new chevron sliding in', cap2.text === '+20s' && cap2.runs >= 1, cap2);
    await p.waitForTimeout(900);
    // G4: at the end nothing is added, nothing shown.
    await p.evaluate(() => { window.__mpv['time-pos'] = '1420'; window.__emit('mpv', { prop: 'duration', value: 1420 }); window.__emit('mpv', { prop: 'time-pos', value: 1420 }); }); await p.waitForTimeout(200);
    await T.tap(rx, cy); await p.waitForTimeout(90); await T.tap(rx, cy); await p.waitForTimeout(120);
    const g4 = await p.evaluate(() => { const d = document.querySelector('.kt-dtap'); return { hidden: !d || d.hidden, text: d?.textContent ?? '', t: document.querySelector('.kt-mpv-video').currentTime }; });
    ok('G4: a double tap forward at the end shows no «+10s»', g4.hidden, g4);
    await p.evaluate(() => { window.__mpv['time-pos'] = '600'; window.__emit('mpv', { prop: 'time-pos', value: 600 }); }); await p.waitForTimeout(900);
    // G8 / G7: hold, swipe up to lock, let go: the chip stays; a tap on it puts the speed back.
    const before = await p.evaluate(() => localStorage.getItem('kt.player'));
    await T.down(cx, cy); await p.waitForTimeout(750); const held = await T.rate();
    const pill = await p.evaluate(() => { const e = document.querySelector('.kt-hpill'); return e && !e.hidden ? e.textContent : ''; });
    ok('hold: the held speed (2×) and its pill', held === 2 && /2×/.test(pill), [held, pill]);
    for (let i = 1; i <= 6; i++) { await T.move(cx, cy - i * 15); await p.waitForTimeout(25); } await T.up(); await p.waitForTimeout(250);
    const chip = await p.evaluate(() => { const c = document.querySelector('.kt-hchip'); const r = c?.getBoundingClientRect(); return { shown: !!c && !c.hidden, text: c?.textContent ?? '', h: r?.height ?? 0, rate: document.querySelector('.kt-mpv-video').playbackRate }; });
    ok('G8: locked, the chip «2× · Speed locked» stays after the finger lifts (48 px tall)', chip.shown && /2×/.test(chip.text) && chip.rate === 2 && chip.h >= 48, chip);
    ok('G7: a hold with no sideways swipe keeps nothing', (await p.evaluate(() => localStorage.getItem('kt.player'))) === before);
    await p.waitForTimeout(1300);
    ok('G8: still there later', await p.evaluate(() => !document.querySelector('.kt-hchip').hidden));
    await p.click('.kt-hchip'); await p.waitForTimeout(250);
    ok('G8: a tap on the chip puts the speed back and hides it', (await T.rate()) === 1 && (await p.evaluate(() => document.querySelector('.kt-hchip').hidden)));
    await p.waitForTimeout(800);
    // G22: «Drag the subtitle…» when the controls come back with a subtitle on.
    if (!(await T.hidden())) { await T.tap(cx, cy); await p.waitForTimeout(500); }
    await T.tap(cx, cy); await p.waitForTimeout(600);
    const hint = await p.evaluate(() => { const e = document.querySelector('.kt-hpill'); return e && !e.hidden ? e.textContent : ''; });
    ok('G22: «Drag the subtitle up or down to move it» once the controls show', /Drag the subtitle/.test(hint), hint);
    ok('G22: counted (three times at most)', (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player')).subPosHints)) >= 1);
    await p.waitForTimeout(400); if (!(await T.hidden())) { await T.tap(cx, cy); await p.waitForTimeout(500); }
    // G17 / G18 / G20: the subtitle grabbed near the bottom of the picture, dragged up, then far down.
    const vr = await p.evaluate(() => { const cs = getComputedStyle(document.querySelector('.kt-player')); return { t: parseFloat(cs.getPropertyValue('--vr-t')) || 0, h: parseFloat(cs.getPropertyValue('--vr-h')) || 0 }; });
    const sy = s.t + (vr.h ? vr.t + vr.h - 15 : s.h - 40); await T.reset();
    await T.down(cx, sy); await p.waitForTimeout(200); for (let i = 1; i <= 6; i++) { await T.move(cx, sy - i * 12); await p.waitForTimeout(30); }
    await p.waitForTimeout(150); let L = await T.log();
    ok('G18: a haptic as the subtitle is grabbed', L.haptics.includes('long'), L.haptics);
    ok('G17: the held line boxed and tinted in mpv', L.sets.some(([n, v]) => n === 'sub-border-style' && v === 'background-box') && L.sets.some(([n, v]) => n === 'sub-back-color' && v === '#66808080'), L.sets.slice(0, 12));
    const posUp = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player')).subPos);
    ok('drag: the place moved up', posUp < 100, posUp);
    for (let i = 1; i <= 10; i++) { await T.move(cx, sy + i * 60); await p.waitForTimeout(20); } await T.up(); await p.waitForTimeout(250);
    L = await T.log(); const posDown = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player')).subPos);
    ok('G20: dragged far down, the line is held on screen (≤ 101, not 150)', posDown <= 101 && posDown >= 95, posDown);
    const lastStyle = L.sets.filter(([n]) => n === 'sub-border-style').pop();
    ok('G17: put back as it was when the finger lifts', lastStyle && lastStyle[1] === 'outline-and-shadow', lastStyle);
    ok('G22: dragged once, the hint is done for good', await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player')).subDragged === true));
    // G23 off (the default): a menu's shade still takes the touch.
    await p.evaluate(() => { const b = [...document.querySelectorAll('.kt-top button')].find((x) => x.getAttribute('aria-label') === 'More'); b?.click(); }); await p.waitForTimeout(400);
    ok('G23 off: the shade takes touches', await p.evaluate(() => { const sc = document.querySelector('.sheet-scrim'); return !!sc && getComputedStyle(sc).pointerEvents !== 'none'; }));
    ok('no page errors (defaults)', T.errs.length === 0, T.errs); await T.ctx.close();
  }
  // ---- choices turned the other way
  {
    const T = await open(br, port, 'en', { instantControls: false, singleTapSides: true, tapLeft: 'custom', dtapLook: 'top', gesturesInPanels: true, levelBounce: true, holdSpeedMemory: 'video', holdPill: false }); const { p } = T; const s = await T.stage(); const cx = s.l + s.w / 2, cy = s.t + s.h * 0.38;
    const h0 = await T.hidden(); await T.tap(cx, cy); await p.waitForTimeout(80); const h1 = await T.hidden(); await p.waitForTimeout(450); const h2 = await T.hidden();
    ok('G1 off: the controls wait for the double-tap window, then change', h1 === h0 && h2 !== h0, [h0, h1, h2]);
    await p.waitForTimeout(400); await T.reset();
    await T.tap(s.l + s.w * 0.9, cy); await p.waitForTimeout(150); let L = await T.log();
    ok('G2: one tap on the right seeks at once (+10 s)', L.cmds.some((a) => a[0] === 'seek' && Math.round(Number(a[1])) === 610), L.cmds);
    const top = await p.evaluate(() => { const e = document.querySelector('.kt-dtap-top'); return e && !e.hidden ? e.textContent : ''; });
    ok('G5: «time at the top»: where it lands and [+delta]', /10:10/.test(top) && /\[\+0:10\]/.test(top), top);
    await p.waitForTimeout(900); await T.reset();
    await T.tap(s.l + s.w * 0.1, cy); await p.waitForTimeout(150); L = await T.log();
    ok('G3: «mpv key» on the left sends MBTN_LEFT_DBL', L.cmds.some((a) => a[0] === 'keypress' && a[1] === 'MBTN_LEFT_DBL'), L.cmds);
    await p.waitForTimeout(500);
    ok('G2: in the top quarter a tap on the side still toggles the controls', await (async () => { const a = await T.hidden(); await T.tap(s.l + s.w * 0.9, s.t + s.h * 0.1); await p.waitForTimeout(500); return (await T.hidden()) !== a; })());
    // G7 per video, G9 no pill: hold, swipe sideways to 3×, let go.
    await p.waitForTimeout(400); await T.down(cx, cy); await p.waitForTimeout(750);
    const pillNow = await p.evaluate(() => { const e = document.querySelector('.kt-hpill'); return e && !e.hidden ? e.textContent : ''; });
    ok('G9: no speed pill while held (switched off)', pillNow === '' && (await T.rate()) === 2, pillNow);
    for (let i = 1; i <= 6; i++) { await T.move(cx + i * 12, cy); await p.waitForTimeout(25); } const swiped = await T.rate(); await T.up(); await p.waitForTimeout(250);
    const mem = await p.evaluate(() => { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/kt\.player\.memory/.test(k)) { const m = JSON.parse(localStorage.getItem(k)); for (const v of Object.values(m)) if (v.holdSpeed) return v.holdSpeed; } } return null; });
    ok('G7: «Per video»: a swiped speed kept for this video only', swiped > 2 && mem === swiped / 1 && (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player')).longPressSpeed ?? 2)) === 2, [swiped, mem]);
    // G25: the level bar wide while the finger swipes, narrow again after.
    await T.drag(s.l + s.w * 0.8, cy + 60, s.l + s.w * 0.8, cy - 80); await p.waitForTimeout(60);
    const during = await p.evaluate(() => { const l = document.querySelector('.kt-level'); return { cls: l.className, w: l.querySelector('.kt-level-track').getBoundingClientRect().width }; });
    await T.up(); await p.waitForTimeout(700); const after = await p.evaluate(() => document.querySelector('.kt-level-track').getBoundingClientRect().width);
    ok('G25: the level bar 32 px under the finger, back to 22 px after', /bounce/.test(during.cls) && /active/.test(during.cls) && Math.round(during.w) === 32 && Math.round(after) === 22, [during, after]);
    // G23: with a menu open, the shade lets the touch through; a tap on the picture closes the menu.
    await p.waitForTimeout(800); if (await T.hidden()) { await T.tap(cx, cy); await p.waitForTimeout(500); }
    await p.evaluate(() => { const b = [...document.querySelectorAll('.kt-top button')].find((x) => x.getAttribute('aria-label') === 'More'); b?.click(); }); await p.waitForTimeout(400);
    const open1 = await p.evaluate(() => !!document.querySelector('.sheet') && getComputedStyle(document.querySelector('.sheet-scrim')).pointerEvents === 'none');
// (The tall menu reaches up over the bars: a bare spot of the player left above it, on neither the menu nor a button.)
    const spot = await p.evaluate(() => { const top = document.querySelector('.sheet').getBoundingClientRect().top; const r = document.querySelector('.kt-stage').getBoundingClientRect();
      for (let y = Math.round(top) - 12; y > r.top + 12; y -= 8) for (let x = Math.round(r.left + r.width / 2); x < r.right - 40; x += 8) { const e = document.elementFromPoint(x, y); if (e && e.closest('.kt-player') && !e.closest('.sheet, button, .kt-top > *')) return { x, y, on: String(e.className) }; } return null; });
    if (spot) await T.tap(spot.x, spot.y); await p.waitForTimeout(400);
    ok('G23: the shade lets touches through and a tap on the picture closes the menu', open1 && !!spot && !(await p.$('.sheet')), [open1, spot]);
    ok('no page errors (choices)', T.errs.length === 0, T.errs); await T.ctx.close();
  }
  // ---- Arabic; the hold and the subtitle drag off
  {
    const T = await open(br, port, 'ar', { holdSpeedOn: false, reverseDoubleTap: true, pinchZoom: false }); const { p } = T; const s = await T.stage(); const cx = s.l + s.w / 2, cy = s.t + s.h * 0.38;
    await T.down(cx, cy); await p.waitForTimeout(800); const r = await T.rate(); await T.up(); await p.waitForTimeout(300);
    ok('G6: «Hold for speed» off: a held finger changes nothing', r === 1, r);
    await p.waitForTimeout(500);
    // «Swap left and right taps»: a double tap on the left goes on — the capsule on the left reads «+10s», its chevron forward.
    { const lx = s.l + s.w * 0.1; await T.tap(lx, cy); await p.waitForTimeout(90); await T.tap(lx, cy); await p.waitForTimeout(120);
      const sw = await p.evaluate(() => { const d = document.querySelector('.kt-dtap'); return { cls: d?.className ?? '', text: d?.querySelector('.kt-dtap-cap')?.textContent ?? '' }; });
      ok('swapped taps: the left side seeks on and reads «+10s» (not «−10s»)', /\bleft\b/.test(sw.cls) && !/\bback\b/.test(sw.cls) && sw.text === '+10s', sw); await p.waitForTimeout(1300); }
    const vr = await p.evaluate(() => { const cs = getComputedStyle(document.querySelector('.kt-player')); return { t: parseFloat(cs.getPropertyValue('--vr-t')) || 0, h: parseFloat(cs.getPropertyValue('--vr-h')) || 0 }; });
    if (!(await T.hidden())) { await T.tap(cx, cy); await p.waitForTimeout(500); }
    const sy = s.t + (vr.h ? vr.t + vr.h - 15 : s.h - 40); await T.down(cx, sy); await p.waitForTimeout(200); for (let i = 1; i <= 6; i++) { await T.move(cx, sy - i * 12); await p.waitForTimeout(30); } await T.up(); await p.waitForTimeout(250);
    ok('G21: the subtitle drag off (the default): its place unchanged', (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player')).subPos ?? 100)) === 100);
    ok('G22 off: no «drag the subtitle» notice was shown or counted while the drag is off', (await p.evaluate(() => (JSON.parse(localStorage.getItem('kt.player')).subPosHints ?? 0))) === 0 && !(await p.evaluate(() => /Drag the subtitle|اسحب/.test(document.querySelector('.kt-hpill')?.textContent ?? ''))));
    // A second finger with «Pinch to zoom» off: the first finger's drag is not measured from it (no seek, no level).
    { await p.waitForTimeout(400); await T.reset(); const A = (dx) => ({ x: s.l + 60 + dx, y: cy, id: 1 }), B = { x: s.l + s.w - 60, y: cy, id: 2 };
      await T.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [A(0)] }); await p.waitForTimeout(30);
      await T.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [A(0), B] }); await p.waitForTimeout(30);
      for (let i = 1; i <= 6; i++) { await T.cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [A(i), B] }); await p.waitForTimeout(40); }
      await T.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [A(6)] }); await p.waitForTimeout(30); await T.up(); await p.waitForTimeout(300);
      const lg = await T.log(); ok('two fingers, pinch off: a 6 px move of the first one seeks nothing, pauses nothing', !lg.cmds.some((c) => c[0] === 'seek') && !lg.sets.some((x) => x[0] === 'pause'), lg); }
    // C32: Slide to unlock left to right in Arabic.
    if (await T.hidden()) { await T.tap(cx, cy); await p.waitForTimeout(400); }
    ok('C32: the lock button is in the bar', await p.evaluate(() => { const b = document.querySelector('.kt-bottom [data-lbtn="lock"]'); b?.click(); return !!b; })); await p.waitForTimeout(300);
    // Locked: a pause from outside (a headset, a call) or the end does not bring the bars back.
    await p.evaluate(() => window.__emit('mpv', { prop: 'pause', value: true })); await p.waitForTimeout(300);
    const lk = await p.evaluate(() => ({ hide: document.querySelector('.kt-player').classList.contains('hide-ui'), top: getComputedStyle(document.querySelector('.kt-top')).display, bottom: getComputedStyle(document.querySelector('.kt-bottom')).display }));
    ok('locked: a pause from outside leaves the bars hidden', lk.hide && lk.top === 'none' && lk.bottom === 'none', lk);
    await p.evaluate(() => window.__emit('mpv', { prop: 'pause', value: false })); await p.waitForTimeout(200);
    await T.tap(cx, cy); await p.waitForTimeout(300);
    const su = await p.evaluate(() => { const el = document.querySelector('.kt-slideunlock'); const k = el.querySelector('.kt-su-knob').getBoundingClientRect(); const r = el.getBoundingClientRect(); return { shown: !el.hidden, dir: getComputedStyle(el).direction, knobLeft: k.left - r.left, w: r.width, kx: k.left + k.width / 2, ky: k.top + k.height / 2, page: document.documentElement.dir }; });
    ok('C32: in Arabic the slider is left to right, its knob at the left', su.shown && su.page === 'rtl' && su.dir === 'ltr' && su.knobLeft < 20, su);
    await T.drag(su.kx, su.ky, su.kx + su.w, su.ky, 10); await T.up(); await p.waitForTimeout(400);
    ok('C32: slid to the right, it unlocks', await p.evaluate(() => document.querySelector('.kt-slideunlock').hidden && !document.querySelector('.kt-player').classList.contains('locked')));
    ok('no page errors (Arabic)', T.errs.length === 0, T.errs); await T.ctx.close();
  }
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
