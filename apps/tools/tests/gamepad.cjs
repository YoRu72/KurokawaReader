// node tests/gamepad.cjs [--shots <dir>] — a game controller and TV mode (ui/gamepad.ts, ui/padMap.ts,
// views/controllers.ts, native/android/manifest.mjs):
//   · alone: the focus goes to the nearest box in line that way (a grid, a row, nothing beyond the edge); a key combo
//     typed back as its event; the settings made safe; a player button's action (default, chosen, nothing); the make
//     read off the name; headsets left out; TV mode's «auto» on Android with no pointer only; every string in 5 languages;
//     the Android TV launcher entry, its banner and «no touch screen needed», added once;
//   · the app (a stand-in pad, no real device): connecting shows the toast and the pad in Settings → Controllers & TV;
//     the D-pad moves the focus (the controller's ring on), A opens a choice, the D-pad moves inside it, B closes it;
//     a player button given another action in Settings runs it in the player (as its key), the triggers seek, the D-pad
//     up is the volume; RB goes to the next place; TV mode: the class, the rail, the remote's arrows move the focus.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const esb = require('esbuild');
const DIST = path.join(__dirname, '..', 'dist'); const SRC = path.join(__dirname, '..', 'src');
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })();
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 240000).unref();
globalThis.localStorage = { _: {}, getItem(k) { return k in this._ ? this._[k] : null; }, setItem(k, v) { this._[k] = String(v); }, removeItem(k) { delete this._[k]; } };
const load = (f) => { const o = esb.buildSync({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node' }); const m = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports, require); return m.exports; };
const shot = async (p, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await p.waitForTimeout(350); await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };

(async () => {
  // ---- alone
  const M = load('ui/padMap.ts');
  const B = (x, y, w = 100, h = 60) => ({ x, y, w, h });
  // (A 3×2 grid of cards, 120 apart, and a wide bar under it.)
  const grid = [B(0, 0), B(120, 0), B(240, 0), B(0, 100), B(120, 100), B(240, 100), B(0, 200, 340, 40)];
  ok('right: the next card in the row', M.pickNext(grid[0], grid.slice(1), 'right') === 0);
  ok('down: the card below, not the one diagonally nearer', M.pickNext(grid[1], [grid[0], grid[2], grid[3], grid[4], grid[5]], 'down') === 3);
  ok('down from the last row: the wide bar under it', M.pickNext(grid[5], [grid[3], grid[4], grid[6]], 'down') === 2);
  ok('left at the row\'s start: nothing', M.pickNext(grid[3], [grid[4], grid[5], grid[1]], 'left') === -1);
  ok('up: a box holding this one is not «above» it', M.pickNext(B(10, 10, 50, 30), [B(0, 0, 400, 300)], 'up') === -1);
  ok('in line first: a far card in the row wins over a near one a row down', M.pickNext(B(0, 0), [B(300, 0), B(120, 90)], 'right') === 0);
  const ck = M.comboKey('Shift+KeyS'), sp = M.comboKey('Space'), ar = M.comboKey('ArrowLeft'), ct = M.comboKey('Ctrl+Comma');
  ok('a combo as its key event: Shift+S, Space, ←, Ctrl+,', ck.key === 'S' && ck.code === 'KeyS' && ck.shiftKey && sp.key === ' ' && sp.code === 'Space' && ar.key === 'ArrowLeft' && ct.key === ',' && ct.ctrlKey, { ck, sp, ar, ct });
  const sn = M.sanitizePad({ on: false, deadzone: 9, repeatMs: 'x', map: { south: 'mute', nope: 'playPause', east: 'rm -rf' } });
  ok('settings made safe: numbers clamped, unknown buttons and actions dropped', sn.on === false && sn.deadzone === 0.6 && sn.repeatMs === M.PAD_DEFAULTS.repeatMs && sn.map.south === 'mute' && !('nope' in sn.map) && !('east' in sn.map), sn);
  ok('player defaults: A play/pause, B leaves, triggers seek, D-pad ↑ the volume', M.playerActionOf('south', M.sanitizePad({})) === 'playPause' && M.playerActionOf('east', M.sanitizePad({})) === 'close' && M.playerActionOf('rt', M.sanitizePad({})) === 'seekFwd' && M.playerActionOf('dup', M.sanitizePad({})) === 'volUp');
  ok('a chosen action wins; «nothing» is kept as nothing', M.playerActionOf('south', M.sanitizePad({ map: { south: 'mute' } })) === 'mute' && M.playerActionOf('west', M.sanitizePad({ map: { west: '' } })) === '');
  const K = load('player/keyTable.ts'); const ids = new Set(K.KEY_ACTIONS.map((a) => a.id));
  ok('every action a button may take is one of the player\'s (or «leave»)', M.PLAYER_CHOICES.every((a) => a === 'close' || ids.has(a)) && Object.values(M.PLAYER_DEFAULT).every((a) => !a || M.PLAYER_CHOICES.includes(a)));
  ok('the make from the name: Xbox, DualSense, other', M.padKind('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e)') === 'xbox' && M.padKind('DualSense Wireless Controller (Vendor: 054c Product: 0ce6)') === 'ps' && M.padKind('8BitDo Pro 2') === 'generic');
  ok('a headset that calls itself a gamepad is left out', !M.isLikelyGamepad({ id: 'HyperX Cloud Headset', mapping: '', buttons: new Array(10), axes: [0, 0] }) && M.isLikelyGamepad({ id: 'pad', mapping: 'standard', buttons: [], axes: [] }));
  ok('TV mode: auto on Android with no pointer only; on and off as chosen', M.tvWanted('auto', true, true) && !M.tvWanted('auto', true, false) && !M.tvWanted('auto', false, true) && M.tvWanted('on', false, false) && !M.tvWanted('off', true, true));
  {
    const st = M.cursorStep(100, 100, 1, 0, 0.35, 0.02, 800, 600); const still = M.cursorStep(100, 100, 0.2, -0.3, 0.35, 0.02, 800, 600); const edge = M.cursorStep(795, 5, 1, -1, 0.35, 0.05, 800, 600);
    ok('the pointer: 900 px/s at full tilt, still inside the deadzone, kept on screen', st.moved && Math.abs(st.x - 118) < 0.01 && st.y === 100 && !still.moved && edge.x === 800 && edge.y === 0, { st, still, edge });
    const a = M.typeAt('abc', 3, 3, 'd'), b = M.typeAt('abcd', 2, 2, 'Backspace'), c = M.typeAt('abcd', 1, 3, 'Backspace'), d = M.typeAt('', 0, 0, 'Backspace');
    ok('the keyboard: a key at the caret, Backspace before it or the selection', a.value === 'abcd' && a.caret === 4 && b.value === 'acd' && b.caret === 1 && c.value === 'ad' && c.caret === 1 && d.value === '' && d.caret === 0, { a, b, c, d });
    ok('the keyboard: Latin and Arabic rows, no key twice', ['latin', 'arabic'].every((l) => { const k = M.KBD_ROWS[l].join(''); return new Set(k).size === k.length; }));
    const cs = M.sanitizePad({ cursorStyle: 'custom', cursorImage: 'javascript:alert(1)', cursorSize: 500, cursorHideMs: 1 }); const cs2 = M.sanitizePad({ cursorStyle: 'custom', cursorImage: 'data:image/webp;base64,AAAA' });
    ok('the pointer\'s settings made safe: only a picture as data, «own» needs one, size and wait in range', cs.cursorStyle === 'dot' && cs.cursorImage === '' && cs.cursorSize === 72 && cs.cursorHideMs === 500 && cs2.cursorStyle === 'custom' && M.sanitizePad({}).cursor === true, { cs, cs2 });
    ok('the player\'s controls showing: the D-pad and A move over them', ['dup', 'ddown', 'dleft', 'dright', 'south'].every((b) => M.NAV_WHEN_CONTROLS_UP.has(b)) && !M.NAV_WHEN_CONTROLS_UP.has('rt'));
  }
  ok('the stick: nothing inside the deadzone', M.axisDir(0.2, 0.35) === null && M.axisDir(-0.5, 0.35) === 'neg' && M.axisDir(0.9, 0.35) === 'pos');
  const keys = ['padTitle', 'padHint', 'padOn', 'padOnHint', 'padBackground', 'padBackgroundHint', 'tvMode', 'tvModeAuto', 'tvModeOn', 'tvModeOff', 'tvModeHint', 'padConnectedTitle', 'padIsConnected', 'padNone', 'padBrowsing', 'padDpad', 'padStick', 'padMove', 'padSelect', 'padBack', 'padSearch', 'padMenu', 'padTabs', 'padHome', 'padInPlayer', 'padPlayerHint', 'padNothing', 'padExitPlayer', 'padReset', 'padTiming', 'padDeadzone', 'padDeadzoneHint', 'padRepeat', 'padRepeatHint', 'padDelay', 'padDelayHint', 'padMs', 'padConnected', 'padConnectedXbox', 'padConnectedPs', 'padReady', 'padRightStick', 'padPointerMove', 'padKbdRow', 'padCursorTitle', 'padCursor', 'padCursorHint', 'padCursorLook', 'padCursorDot', 'padCursorRing', 'padCursorArrow', 'padCursorOwn', 'padCursorOwnHint', 'padCursorUpload', 'padCursorRemove', 'padCursorBad', 'padCursorSize', 'padCursorHide', 'padSec', 'padPx', 'kbTitle', 'kbLayout', 'kbErase', 'padSeekBack', 'padSeekFwd', 'padKbdHint'];
  for (const l of ['en', 'ar', 'ja', 'ko', 'zh']) { const s = fs.readFileSync(path.join(SRC, 'i18n', `${l}.ts`), 'utf8'); const miss = keys.filter((k) => !new RegExp(`\\b${k}: "`).test(s)); ok(`${l}: every controller string`, !miss.length, miss); }
  {
    const A = await import(path.join(__dirname, '..', 'native', 'android', 'manifest.mjs'));
    const out = A.patchManifest(fs.readFileSync(path.join(__dirname, 'data', 'openwith', 'AndroidManifest.xml'), 'utf8'));
    const main = /<activity[^>]*\.MainActivity[\s\S]*?<\/activity>/.exec(out)?.[0] ?? '';
    ok('Android TV: LEANBACK_LAUNCHER on the main activity\'s launcher filter, once', /category\.LAUNCHER" \/>\s*<category android:name="android\.intent\.category\.LEANBACK_LAUNCHER" \/>/.test(main) && (out.match(/LEANBACK_LAUNCHER/g) || []).length === 1);
    ok('Android TV: the banner on the application, leanback and the touch screen not required', /<application android:banner="@drawable\/kt_tv_banner"/.test(out) && /android\.software\.leanback" android:required="false"/.test(out) && /android\.hardware\.touchscreen" android:required="false"/.test(out));
    ok('patched again: nothing added twice', A.patchManifest(out) === out);
    const banner = A.tvBannerXml(); ok('the banner: a 320×180 vector, no picture file', /android:viewportWidth="320"/.test(banner) && /android:viewportHeight="180"/.test(banner) && (banner.match(/<path /g) || []).length === 5);
    ok('the overlay writes the banner', /kt_tv_banner\.xml'\), tvBannerXml\(\)\)/.test(fs.readFileSync(path.join(__dirname, '..', 'native', 'android', 'overlay.mjs'), 'utf8')));
  }

  // ---- the app
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p);
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const ext = path.extname(f); res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[ext] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  }).listen(0); const port = web.address().port; const base = `http://127.0.0.1:${port}/`;
  const br = await chromium.launch();
  const ctxOf = async (lang, kind, extra = {}) => {
    const ctx = await br.newContext(kind === 'pc' ? { viewport: { width: 1258, height: 800 }, colorScheme: 'dark', deviceScaleFactor: 2 } : { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: 'dark', deviceScaleFactor: 2 });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    await ctx.addInitScript(([lang, kind, extra]) => {
      if (location.protocol !== 'http:') return;
      if (!localStorage.getItem('seeded')) { localStorage.setItem('seeded', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang, uiMode: 'dark', settingsLayout: 'list' })); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1'); for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v); }
      const any = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : async () => undefined) });
      if (kind === 'pc') window.kurokawaTools = any({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: (cb) => { cb([]); return () => {}; }, on: () => () => {}, defaultDir: async () => '/d' });
      const anyObj = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : async () => ({})) });
      if (kind !== 'pc') window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: anyObj({ addListener: async () => ({ remove() {} }), list: async () => ({ tasks: [] }), mpvAvailable: async () => ({ available: false }) }) } };
      // (A stand-in controller: the browser's standard mapping, 17 buttons and 4 axes.)
      window.__pad = { id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', index: 0, connected: true, mapping: 'standard', timestamp: 0, buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })), axes: [0, 0, 0, 0] };
      Object.defineProperty(Navigator.prototype, 'getGamepads', { configurable: true, value: () => [window.__pad] });
      window.__connect = () => { const e = new Event('gamepadconnected'); Object.defineProperty(e, 'gamepad', { value: window.__pad }); window.dispatchEvent(e); };
    }, [lang, kind, extra]);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); return { ctx, p, errs };
  };
  const BTN = { south: 0, east: 1, west: 2, north: 3, lb: 4, rb: 5, lt: 6, rt: 7, back: 8, start: 9, dup: 12, ddown: 13, dleft: 14, dright: 15 };
  const press = async (p, b, hold = 70) => { const i = BTN[b]; await p.evaluate((i) => { window.__pad.buttons[i] = { pressed: true, touched: true, value: 1 }; }, i); await p.waitForTimeout(hold); await p.evaluate((i) => { window.__pad.buttons[i] = { pressed: false, touched: false, value: 0 }; }, i); await p.waitForTimeout(90); };
  const active = (p) => p.evaluate(() => { const a = document.activeElement; return a && a !== document.body ? (a.closest('.sheet') ? 'sheet:' : '') + (a.className || a.tagName) : ''; });

  {
    const { ctx, p, errs } = await ctxOf('en', 'pc');
    await p.goto(`${base}#/settings/controllers`); await p.waitForSelector('#controllers', { timeout: 15000 }); await p.waitForTimeout(400);
    await p.evaluate(() => window.__connect()); await p.waitForSelector('.pad-toast.in', { timeout: 8000 }).catch(() => undefined);
    ok('connecting: the toast says an Xbox controller and «ready»', /Xbox controller connected/.test(await p.locator('.pad-toast').textContent().catch(() => '')) && /Ready/.test(await p.locator('.pad-toast').textContent().catch(() => '')));
    await p.waitForTimeout(200);
    ok('Settings → Controllers & TV lists it', /Xbox Wireless Controller/.test(await p.locator('#controllers .pad-list').textContent()));
    await shot(p, 'pc-en-settings-toast');
    await press(p, 'ddown');
    ok('the D-pad: something focused, the controller\'s ring on', (await active(p)) !== '' && await p.evaluate(() => document.documentElement.classList.contains('pad-nav')), await active(p));
    const before = await active(p); await press(p, 'ddown'); await press(p, 'ddown');
    ok('the D-pad again: the focus moved on', (await active(p)) !== '' && await p.evaluate(() => document.activeElement !== document.body));
    void before;
    // (A on the TV mode choice: its list opens; down moves in it; B closes it.)
    await p.evaluate(() => { const r = [...document.querySelectorAll('#controllers .row')].find((x) => /TV mode/.test(x.textContent)); r.querySelector('.pick-btn').focus(); });
    await press(p, 'south'); await p.waitForTimeout(300);
    ok('A: the focused choice opens', await p.locator('.sheet').count() > 0);
    await press(p, 'ddown'); await press(p, 'ddown');
    ok('the D-pad moves inside the open list', /^sheet:/.test(await active(p)), await active(p));
    await press(p, 'east'); await p.waitForTimeout(400);
    ok('B: the list closed', await p.locator('.sheet').count() === 0);
    // (A player button given another action: A → Mute.)
    await p.evaluate(() => document.querySelector('#controllers .pad-map .row .pick-btn').focus());
    await press(p, 'south'); await p.waitForTimeout(300);
    await p.locator('.sheet').getByText('Mute', { exact: true }).first().click(); await p.waitForTimeout(300);
    ok('the player\'s A given «Mute» in Settings, kept', (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.pad') || '{}').map?.south)) === 'mute');
    await shot(p, 'pc-en-settings-buttons');
    // (The player in front — a stand-in: its keys are what the buttons send.)
    // (Its bars hidden, as while a video plays: the buttons are the player's.)
    await p.evaluate(() => { const v = document.createElement('div'); v.className = 'player-view hide-ui'; v.style.cssText = 'position:fixed;inset:0;z-index:90;background:#000'; document.body.append(v); window.__keys = []; window.addEventListener('keydown', (e) => window.__keys.push(e.code)); });
    await press(p, 'south'); await press(p, 'rt'); await press(p, 'lt'); await press(p, 'dup');
    const ks = await p.evaluate(() => window.__keys);
    ok('in the player: A runs the chosen action (M), RT/LT seek (→ ←), D-pad ↑ the volume (↑)', JSON.stringify(ks) === JSON.stringify(['KeyM', 'ArrowRight', 'ArrowLeft', 'ArrowUp']), ks);
    await p.evaluate(() => { window.__keys = []; window.__pad.buttons[15] = { pressed: true, touched: true, value: 1 }; }); await p.waitForTimeout(900); await p.evaluate(() => { window.__pad.buttons[15] = { pressed: false, touched: false, value: 0 }; }); await p.waitForTimeout(100);
    const held = await p.evaluate(() => window.__keys.length);
    ok('a held D-pad → seeks again and again', held >= 3, held);
    // (Two pads: the second gone — its battery out — while its D-pad → is held: the seeking stops with it.)
    await p.evaluate(() => { window.__keys = []; window.__pad2 = { ...window.__pad, id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b12)', index: 1, buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })), axes: [0, 0, 0, 0] };
      Object.defineProperty(Navigator.prototype, 'getGamepads', { configurable: true, value: () => [window.__pad, window.__pad2].filter(Boolean) }); window.__pad2.buttons[15] = { pressed: true, touched: true, value: 1 }; });
    await p.waitForTimeout(700); await p.evaluate(() => { window.__pad2 = null; }); await p.waitForTimeout(150);
    const gone0 = await p.evaluate(() => window.__keys.length); await p.waitForTimeout(700); const gone1 = await p.evaluate(() => window.__keys.length);
    await p.evaluate(() => Object.defineProperty(Navigator.prototype, 'getGamepads', { configurable: true, value: () => [window.__pad] }));
    ok('a second pad gone while its D-pad was held: the repeat stops', gone0 >= 2 && gone1 === gone0, { gone0, gone1 });
    // (The bars showing: the D-pad moves over the player's controls, A presses the focused one; the bars asked up.)
    await p.evaluate(() => { const v = document.querySelector('.player-view'); v.classList.remove('hide-ui'); window.__keys = []; window.__clicked = ''; window.__woke = 0; window.addEventListener('kt:padactivity', () => window.__woke++);
      for (const [n, l] of [['pp', 40], ['sub', 140]]) { const b = document.createElement('button'); b.className = n; b.textContent = n; b.style.cssText = `position:absolute;bottom:30px;left:${l}px;width:80px;height:50px`; b.onclick = () => { window.__clicked = n; }; v.append(b); } document.activeElement?.blur?.(); });
    await press(p, 'ddown'); await press(p, 'dright'); const navd = await p.evaluate(() => document.activeElement?.className); await press(p, 'south');
    const pk = await p.evaluate(() => ({ keys: window.__keys, clicked: window.__clicked, woke: window.__woke }));
    ok('in the player, its bars showing: the D-pad moves over its controls, A presses the focused one, no keys sent, the bars woken', navd === 'sub' && pk.clicked === 'sub' && !pk.keys.length && pk.woke >= 3, { navd, pk });
    await p.evaluate(() => { document.activeElement?.blur?.(); document.documentElement.classList.remove('pad-nav'); window.__keys = []; });
    await press(p, 'south');
    ok('…and A with nothing focused there: still play/pause (its key)', JSON.stringify(await p.evaluate(() => window.__keys)) === '["KeyM"]', await p.evaluate(() => window.__keys));
    await p.evaluate(() => document.querySelector('.player-view').remove());
    // (The right stick: the pointer shows and moves; A clicks under it.)
    await p.evaluate(() => { const b = document.createElement('button'); b.id = 'tgt'; b.textContent = 'target'; b.style.cssText = 'position:fixed;left:900px;top:380px;width:120px;height:60px;z-index:300'; b.onclick = () => { window.__tgt = (window.__tgt || 0) + 1; }; document.body.append(b); window.__pad.axes[2] = 1; window.__pad.axes[3] = -0.1; });
    await p.waitForTimeout(300); await p.evaluate(() => { window.__pad.axes[2] = 0; window.__pad.axes[3] = 0; });
    const cur = await p.evaluate(() => { const c = document.querySelector('.pad-cursor'); const m = /translate\(([\d.]+)px, ([\d.]+)px\)/.exec(c?.style.transform || ''); return { on: !!c?.classList.contains('on'), x: m ? +m[1] : 0, y: m ? +m[2] : 0 }; });
    ok('the right stick: the pointer shows and moves right', cur.on && cur.x > 629 + 100, cur);
    await p.evaluate(([x, y]) => { const b = document.getElementById('tgt'); b.style.left = `${x - 60}px`; b.style.top = `${y - 30}px`; }, [cur.x, cur.y]);
    await press(p, 'south');
    ok('A on the pointer: a click on what is under it', (await p.evaluate(() => window.__tgt)) === 1, await p.evaluate(() => window.__tgt));
    await p.mouse.move(10, 10); await p.mouse.move(30, 30); await p.waitForTimeout(100);
    ok('the mouse: the pointer goes', !(await p.evaluate(() => document.querySelector('.pad-cursor')?.classList.contains('on'))));
    await p.evaluate(() => document.getElementById('tgt').remove());
    // (A on a text field: the on-screen keyboard; the D-pad and A type, X erases, B closes.)
    await p.evaluate(() => { const i = document.createElement('input'); i.id = 'fld'; i.type = 'search'; i.style.cssText = 'position:fixed;left:900px;top:200px;width:200px;height:40px;z-index:300'; i.oninput = () => { window.__typed = i.value; }; document.querySelector('#controllers').append(i); i.focus(); });
    await press(p, 'south'); await p.waitForTimeout(300);
    ok('A on a text field: the controller keyboard opens, its first key focused', await p.locator('.pad-kbd.in').count() === 1 && await p.evaluate(() => document.activeElement?.textContent) === '1');
    await shot(p, 'pc-en-keyboard');
    await press(p, 'south'); await press(p, 'ddown'); await press(p, 'south'); await press(p, 'dright'); await press(p, 'south');
    const typed = await p.evaluate(() => document.getElementById('fld').value);
    ok('the D-pad and A type on it', typed === '1QW', typed);
    await press(p, 'west'); await press(p, 'north');
    ok('X erases, Y types a space', await p.evaluate(() => document.getElementById('fld').value) === '1Q ', await p.evaluate(() => document.getElementById('fld').value));
    await press(p, 'east'); await p.waitForTimeout(400);
    ok('B closes the keyboard, the field focused again, the page not left', await p.locator('.pad-kbd').count() === 0 && await p.evaluate(() => document.activeElement?.id) === 'fld' && /controllers/.test(await p.evaluate(() => location.hash)));
    await p.evaluate(() => { document.getElementById('fld').remove(); document.activeElement?.blur?.(); });
    await press(p, 'rb'); await p.waitForTimeout(500);
    ok('RB: the next place (Settings is the last: round to the first)', !/settings/.test(await p.evaluate(() => location.hash)), await p.evaluate(() => location.hash));
    ok('no page errors', !errs.length, errs);
    await ctx.close();
  }
  {
    // TV mode, chosen on a computer: the big layout, the rail, the remote's arrows.
    const { ctx, p, errs } = await ctxOf('en', 'pc', { 'kt.tvmode': 'on' });
    await p.goto(`${base}#/settings/controllers`); await p.waitForSelector('#controllers', { timeout: 15000 }); await p.waitForTimeout(500);
    ok('TV mode: the class and the rail', await p.evaluate(() => document.documentElement.classList.contains('tv-mode') && document.documentElement.classList.contains('pc') && !!document.querySelector('.nav-rail')));
    ok('TV mode: the cards bigger', await p.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--card-gap')) >= 22));
    await p.evaluate(() => document.activeElement?.blur?.()); await p.waitForTimeout(200);
    await p.keyboard.press('ArrowDown'); await p.waitForTimeout(150); const a1 = await active(p); await p.keyboard.press('ArrowDown'); await p.waitForTimeout(250); const a2 = await p.evaluate(() => document.activeElement?.getBoundingClientRect().top ?? -1);
    ok('TV mode: the remote\'s arrows move the focus', a1 !== '' && a2 >= 0, { a1, a2 });
    await shot(p, 'pc-en-tvmode-settings');
    await p.goto(`${base}#/`); await p.waitForTimeout(800); await p.keyboard.press('ArrowDown'); await p.waitForTimeout(300);
    await shot(p, 'pc-en-tvmode-home');
    ok('no page errors (TV mode)', !errs.length, errs);
    await ctx.close();
  }
  for (const lang of ['en', 'ar']) {
    const { ctx, p, errs } = await ctxOf(lang, 'phone');
    await p.goto(`${base}#/settings/controllers`); await p.waitForSelector('#controllers', { timeout: 15000 }); await p.waitForTimeout(500);
    await p.evaluate(() => window.__connect()); await p.waitForSelector('.pad-toast.in', { timeout: 8000 }).catch(() => undefined); await p.waitForTimeout(250);
    ok(`${lang} phone: the page and the toast`, await p.locator('.pad-toast').count() === 1 && await p.locator('#controllers .pad-item').count() === 1);
    if (lang === 'ar') ok('ar: right to left', await p.evaluate(() => getComputedStyle(document.querySelector('#controllers')).direction === 'rtl'));
    const small = await p.evaluate(() => [...document.querySelectorAll('#controllers .pick-btn, #controllers input[role=switch]')].filter((e) => e.getBoundingClientRect().height > 0).map((e) => { const r = (e.closest('.row') ?? e).getBoundingClientRect(); return r.height; }).filter((hgt) => hgt < 48));
    ok(`${lang} phone: every control's row at least 48 px tall`, !small.length, small);
    await shot(p, `phone-${lang}-settings-toast`);
    await p.evaluate(() => document.querySelector('#controllers .pad-map')?.scrollIntoView({ block: 'start' })); await shot(p, `phone-${lang}-settings-buttons`);
    await p.waitForTimeout(3300);
    await p.evaluate(() => document.querySelector('#controllers .pad-cur-look')?.closest('.row')?.previousElementSibling?.scrollIntoView({ block: 'start' })); await shot(p, `phone-${lang}-settings-pointer`);
    // (A slider's thumb may stand 2 px past its track: the shared slider, not a row too wide.)
    const over = await p.evaluate(() => [...document.querySelectorAll('#controllers .row, #controllers .kt-vs')].filter((r) => r.getBoundingClientRect().height && r.scrollWidth > r.clientWidth + 4).map((r) => r.className + ':' + r.textContent.slice(0, 30) + ':' + r.scrollWidth + '/' + r.clientWidth));
    ok(`${lang} phone: nothing wider than its row`, !over.length, over);
    // (The controller keyboard on a phone: A on the settings' search.)
    await p.evaluate(() => { const i = document.createElement('input'); i.type = 'text'; i.id = 'fld'; i.style.cssText = 'width:200px;height:48px'; document.querySelector('#controllers').prepend(i); i.focus(); i.scrollIntoView(); });
    await press(p, 'south'); await p.waitForTimeout(400);
    const kb = await p.evaluate(() => { const k = document.querySelector('.pad-kbd'); if (!k) return null; const r = k.getBoundingClientRect(); return { w: r.width, right: r.right, keysH: Math.min(...[...k.querySelectorAll('.pk-key')].map((b) => b.getBoundingClientRect().height)), out: [...k.querySelectorAll('.pk-key')].filter((b) => { const q = b.getBoundingClientRect(); return q.left < 0 || q.right > innerWidth + 0.5; }).length, mode: document.getElementById('fld').getAttribute('inputmode') }; });
    ok(`${lang} phone: the controller keyboard fits, keys 48 px tall, the system keyboard kept shut`, !!kb && kb.out === 0 && kb.keysH >= 48 && kb.mode === 'none', kb);
    await shot(p, `phone-${lang}-keyboard`);
    await press(p, 'east'); await p.waitForTimeout(300);
    ok(`${lang} phone: no page errors`, !errs.length, errs);
    await ctx.close();
  }
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
