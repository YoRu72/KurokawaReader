// node tests/pckeys2.cjs [--shots <dir>] — KEYS1: the computer's player keys, «everything has a job».
//   · alone: + / = / numpad + raise the volume, - / numpad - lower it; the speed keys on [ ] and Backspace = 1×; Ctrl+±
//     the audio delay, Alt+± the zoom (Alt+Backspace back), PgUp/PgDn chapters; every action has a default key, no key
//     twice; the groups Playback, Sound, Subtitles, Picture, Clips and pictures, Window, Navigation; a saved custom key
//     wins over a new default (that action left unbound and flagged);
//   · the player (a computer): + and - change the volume; Ctrl + drag up/down changes the speed with an indicator and
//     snaps to 1×, a plain drag changes nothing; the «?» list shows the table's groups;
//   · Settings: «Shortcuts» its own section right after «General» on a computer, the player's keys only on a phone; rebind (press a key),
//     the conflict said with Swap / Cancel, Reset, kept after a reload; typing in its search field types; RTL in Arabic.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const esb = require('esbuild');
const DIST = path.join(__dirname, '..', 'dist'); const SRC = path.join(__dirname, '..', 'src');
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })();
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();
globalThis.localStorage = { _: {}, getItem(k) { return k in this._ ? this._[k] : null; }, setItem(k, v) { this._[k] = String(v); }, removeItem(k) { delete this._[k]; } };
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
const shot = async (p, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await p.waitForTimeout(350); await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };

(async () => {
  // ---- alone
  const K = await load('player/keyTable.ts'); const d = K.keysOf({}); const has = (id, ...ks) => ks.every((k) => (d[id] ?? []).includes(k));
  ok('+ / = / numpad + → volume up; - / numpad - → volume down (↑/↓ kept)', has('volUp', 'ArrowUp', 'Shift+Equal', 'Equal', 'NumpadAdd') && has('volDown', 'ArrowDown', 'Minus', 'NumpadSubtract'), { up: d.volUp, down: d.volDown });
  ok('speed on [ ] (and { } fine), Backspace = 1×', has('speedUp', 'BracketRight') && has('speedDown', 'BracketLeft') && has('speedReset', 'Backspace') && !Object.entries(d).some(([id, ks]) => /^speed/.test(id) && ks.some((k) => /^(Shift\+)?(Equal|Minus)$/.test(k))), { speedUpFine: d.speedUpFine, speedDownFine: d.speedDownFine, speedReset: d.speedReset });
  ok('audio delay Ctrl+± (50 ms), zoom Alt+± and Alt+Backspace, chapters PgUp/PgDn', has('audioDelayPlus', 'Ctrl+Equal') && has('audioDelayMinus', 'Ctrl+Minus') && has('zoomIn', 'Alt+Equal') && has('zoomOut', 'Alt+Minus') && has('zoomReset', 'Alt+Backspace') && has('chapterNext', 'PageUp') && has('chapterPrev', 'PageDown'), { ad: [d.audioDelayPlus, d.audioDelayMinus], z: [d.zoomIn, d.zoomOut, d.zoomReset], ch: [d.chapterNext, d.chapterPrev] });
  // (P12: another player's actions, where §5 of the port puts them; [ ] a quarter, Shift+[ ] a twentieth.)
  ok('another player\'s actions: PiP U, lock Ctrl+L, stats Ctrl+I, skip Enter / Ctrl+K, aspect Alt+V, audio Y / Shift+Y, fine sub delay Shift+Z/X, short seek Ctrl+Shift+←/→, coarse volume Shift+↑/↓',
    has('pip', 'KeyU') && has('lock', 'Ctrl+KeyL') && has('stats', 'Ctrl+KeyI') && has('skipSegment', 'Enter', 'Ctrl+KeyK') && has('aspect', 'Alt+KeyV') && has('nextAudio', 'KeyB', 'KeyY') && has('prevAudio', 'Shift+KeyY') && has('subDelayMinusFine', 'Shift+KeyZ') && has('subDelayPlusFine', 'Shift+KeyX') && has('seekBackShort', 'Ctrl+Shift+ArrowLeft') && has('seekFwdShort', 'Ctrl+Shift+ArrowRight') && has('volUpBig', 'Shift+ArrowUp') && has('volDownBig', 'Shift+ArrowDown'));
  ok('another player\'s actions: streams W, episodes Shift+E, clear A-B Shift+L, sleep at the end Ctrl+Shift+L, download D, layout Ctrl+E, reload Ctrl+Alt+R, restart the stream Ctrl+Alt+S, GIF Ctrl+Shift+G; T stays the subtitles',
    has('streams', 'KeyW') && has('episodes', 'Shift+KeyE') && has('clearAb', 'Backslash', 'Shift+KeyL') && has('sleepEnd', 'Ctrl+Shift+KeyL') && has('download', 'KeyD') && has('editLayout', 'Ctrl+KeyE') && has('reload', 'Ctrl+Alt+KeyR') && has('restartStream', 'Ctrl+Alt+KeyS') && has('gif', 'Ctrl+Shift+KeyG') && has('toggleSubs', 'KeyT'));
  ok('a reload key is not refused as the app\'s own (Ctrl+R alone is)', !K.reservedWhy('Ctrl+Alt+KeyR') && K.reservedWhy('Ctrl+KeyR') === 'scReservedApp');
  const none = K.KEY_ACTIONS.filter((a) => !(d[a.id] ?? []).length).map((a) => a.id); ok('every action has a default key', !none.length, none);
  const all = Object.values(d).flat(); ok('no key twice', all.length === new Set(all).size, all.filter((k, i) => all.indexOf(k) !== i));
  ok('the groups, in order', JSON.stringify(K.KEY_GROUPS) === JSON.stringify(['playback', 'sound', 'subtitles', 'picture', 'pictures', 'window', 'seeking']), K.KEY_GROUPS);
  const mig = { speedUpFine: ['Equal'] }; const dm = K.keysOf(mig);
  ok('migration: a saved custom key wins; the new default that collides is left out and flagged', (dm.speedUpFine ?? []).includes('Equal') && !(dm.volUp ?? []).includes('Equal') && (K.collisions?.(mig).volUp ?? []).includes('Equal'), { volUp: dm.volUp, flagged: K.collisions?.(mig) });
  for (const l of ['en', 'ar', 'ja', 'ko', 'zh']) { const s = fs.readFileSync(path.join(SRC, 'i18n', `${l}.ts`), 'utf8'); ok(`${l}: the new actions and groups named`, ['scAudioDelayPlus', 'scAudioDelayMinus', 'scZoomIn', 'scZoomOut', 'scZoomReset', 'scChapterNext', 'scChapterPrev', 'scGroup_sound', 'scGroup_subtitles', 'scGroup_picture', 'scSleepEnd', 'scSkipSegment', 'scEpisodes', 'scStreams', 'scVolUpBig', 'scVolDownBig', 'scPrevAudio', 'scSubEarlierFine', 'scSubLaterFine', 'scAspect', 'scGif', 'scPip', 'scLock', 'scStats', 'scEditLayout', 'scDownload', 'scReload', 'scRestartStream', 'scConflictWarn'].every((k) => new RegExp(`\\b${k}:`).test(s))); }

  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    const f = p === '/clip.webm' ? path.join(__dirname, 'fixtures', 'clip-320x180.webm') : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webm': 'video/webm' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  }).listen(0); const port = web.address().port; const br = await chromium.launch();
  const ctxOf = async (lang, kind = 'pc', theme = 'dark') => {
    const ctx = await br.newContext(kind === 'pc' ? { viewport: { width: 1280, height: 800 }, colorScheme: theme } : { viewport: { width: 412, height: 900 }, hasTouch: true, isMobile: true, colorScheme: theme });
    await ctx.addInitScript(([lang, kind, theme]) => {
      if (location.protocol !== 'http:') return;
      if (!localStorage.getItem('seeded')) { localStorage.setItem('seeded', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang, uiMode: theme, settingsLayout: 'list' })); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1'); }
      const any = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : async () => undefined) });
      if (kind === 'pc') window.kurokawaTools = any({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: (cb) => { cb([]); return () => {}; }, on: () => () => {}, defaultDir: async () => '/d' });
      else window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: any({ addListener: async () => ({ remove() {} }), list: async () => ({ tasks: [] }), mpvAvailable: async () => ({ available: false }) }) } };
    }, [lang, kind, theme]);
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message)); return { ctx, p };
  };
  // ---- the player
  { const { ctx, p } = await ctxOf('en');
    await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForTimeout(800);
    await p.evaluate((port) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: `http://127.0.0.1:${port}/clip.webm`, name: 'Clip.webm' } })), port);
    await p.waitForSelector('.kt-player video', { timeout: 15000 }); await p.waitForTimeout(1200);
    const vol = () => p.evaluate(() => document.querySelector('.kt-player video').volume);
    await p.evaluate(() => { document.querySelector('.kt-player video').volume = 0.5; document.activeElement?.blur?.(); });
    await p.keyboard.press('Minus'); await p.waitForTimeout(150); const v1 = await vol();
    await p.keyboard.press('Equal'); await p.keyboard.press('Equal'); await p.waitForTimeout(150); const v2 = await vol();
    await p.keyboard.press('Shift+Equal'); await p.waitForTimeout(150); const v3 = await vol();
    ok('player: - lowers the volume, = and + raise it', v1 < 0.5 && v2 > v1 && v3 > v2, { v1, v2, v3 });
    const rate = () => p.evaluate(() => document.querySelector('.kt-player video').playbackRate);
    const box = await p.evaluate(() => { const r = document.querySelector('.kt-stage, .kt-player video').getBoundingClientRect(); return { x: r.left + r.width / 4, y: r.top + r.height / 2 }; });   // (beside the big play button: a mouse move shows the bars)
    // (A plain drag up: nothing.)
    const rb = await rate(); await p.mouse.move(box.x, box.y); await p.mouse.down(); await p.mouse.move(box.x, box.y - 60, { steps: 6 }); await p.mouse.move(box.x, box.y - 160, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(400);
    const r0 = await rate(); ok('player: a plain drag up leaves the speed', Math.abs(r0 - rb) < 0.001, { rb, r0 });
    // (Ctrl + drag up: faster, with an indicator; down past the middle snaps to 1×; down: slower.)
    await p.keyboard.down('Control'); await p.mouse.move(box.x, box.y); await p.mouse.down(); await p.mouse.move(box.x, box.y - 60, { steps: 6 }); await p.mouse.move(box.x, box.y - 150, { steps: 6 });
    // (A computer shows the speed on its card at the top: pc/hud.ts.)
    const ind = await p.evaluate(() => { const c = document.querySelector('.pcx-hud-speed.on .pcx-hud-val'); if (c) return c.textContent; const f = document.querySelector('.kt-hpill.kt-say'); return f && !f.hidden ? f.textContent : ''; }); const r1 = await rate();
    await shot(p, 'ctrl-drag-speed');
    await p.mouse.move(box.x, box.y + 4, { steps: 8 }); const r2 = await rate();
    await p.mouse.move(box.x, box.y + 150, { steps: 8 }); const r3 = await rate(); await p.mouse.up(); await p.keyboard.up('Control'); await p.waitForTimeout(300); const r4 = await rate();
    ok('player: Ctrl + drag up → faster, the speed shown while dragging', r1 > rb * 1.2 && /×/.test(ind), { rb, r1, ind });
    ok('player: back near the start → snaps to 1×', Math.abs(r2 - 1) < 0.001, r2);
    ok('player: Ctrl + drag down → slower, kept on release', r3 < 0.9 && Math.abs(r4 - r3) < 0.001, { r3, r4 });
    await p.keyboard.press('Backspace'); await p.waitForTimeout(150); ok('player: Backspace → 1×', Math.abs((await rate()) - 1) < 0.001, await rate());
    await p.keyboard.press('BracketRight'); await p.waitForTimeout(150); const q1 = await rate(); await p.keyboard.press('Shift+BracketLeft'); await p.waitForTimeout(150); const q2 = await rate(); await p.keyboard.press('Backspace');
    ok('player: ] a quarter faster, Shift+[ a twentieth slower', Math.abs(q1 - 1.25) < 0.001 && Math.abs(q2 - 1.2) < 0.001, { q1, q2 });
    await p.evaluate(() => { document.querySelector('.kt-player video').volume = 0.2; }); await p.keyboard.press('Shift+ArrowUp'); await p.waitForTimeout(150); const w1 = await vol(); await p.keyboard.press('Shift+ArrowDown'); await p.waitForTimeout(150); const w2 = await vol();
    ok('player: Shift+↑ / Shift+↓ the volume by half', Math.abs(w1 - 0.7) < 0.01 && Math.abs(w2 - 0.2) < 0.01, { w1, w2 });
    await p.keyboard.press('Shift+Slash'); await p.waitForSelector('.sheet', { timeout: 5000 }).catch(() => undefined); await p.waitForTimeout(400);
    const help = await p.evaluate(() => [...document.querySelectorAll('.sheet h4, .sheet h5, .sheet .kt-keys-group')].map((x) => x.textContent.trim()));
    ok('the «?» list: the same groups as the settings table', JSON.stringify(help) === JSON.stringify(['Playback', 'Sound', 'Subtitles', 'Picture', 'Clips and pictures', 'Window', 'Navigation']), help);
    await shot(p, 'help-list-en');
    ok('player: no page errors', !p.errs.length, p.errs); await ctx.close(); }
  // ---- Settings
  for (const lang of ['en', 'ar']) {
    const { ctx, p } = await ctxOf(lang); const L = `settings pc ${lang}:`;
    await p.goto(`http://127.0.0.1:${port}/#/settings`); await p.waitForSelector(':is(.settings-nav, .kset-rail-nav) [data-sec]', { timeout: 15000, state: 'attached' }); await p.waitForTimeout(500);
    const secs = await p.evaluate(() => [...document.querySelectorAll(':is(.settings-nav, .kset-rail-nav) [data-sec]')].map((b) => b.dataset.sec));
    // (The rail groups the pages in bands now — views/settingsPc.ts —: Shortcuts is a page of its own, under Devices.)
    ok(`${L} «Shortcuts» a page of its own in the rail`, secs.includes('shortcuts') && !!(await p.$('[data-band="devices"] [data-sec="shortcuts"]')), secs);
    await p.evaluate(() => document.querySelector(':is(.settings-nav, .kset-rail-nav) [data-sec="shortcuts"]')?.click()); await p.waitForSelector('#shortcuts .kt-key-row', { timeout: 5000 }).catch(() => undefined); await p.waitForTimeout(400);
    const tbl = await p.evaluate(() => ({ rows: document.querySelectorAll('#shortcuts .kt-key-row').length, groups: [...document.querySelectorAll('#shortcuts .kt-keys-group')].map((x) => x.textContent), inPlayer: !!document.querySelector('#player .kt-keys'), dir: document.documentElement.dir }));
    ok(`${L} the table there (every action, the seven groups), not under Player`, tbl.rows >= 50 && tbl.groups.length === 8 && !tbl.inPlayer, tbl);
    await shot(p, `settings-shortcuts-${lang}`);
    if (lang === 'en') {
      // (Rebind «Mute» to U; a reload keeps it.)
      await p.evaluate(() => { const c = document.querySelector('#shortcuts .kt-key-row[data-action="mute"] .kt-key-chip:not(.add)'); c?.scrollIntoView({ block: 'center' }); c?.click(); }); await p.waitForTimeout(300);
      const cap = await p.evaluate(() => !!document.querySelector('#shortcuts .kt-key-chip.capturing')); await shot(p, 'settings-rebinding');
      await p.keyboard.press('KeyQ'); await p.waitForTimeout(300);
      ok(`${L} rebind: the chip asks for a key, Q taken`, cap && await p.evaluate(() => (JSON.parse(localStorage.getItem('kt.player.keys') || '{}').mute ?? []).includes('KeyQ')), await p.evaluate(() => localStorage.getItem('kt.player.keys')));
      await p.reload(); await p.waitForSelector(':is(.settings-nav, .kset-rail-nav) [data-sec]', { state: 'attached' }); await p.evaluate(() => document.querySelector(':is(.settings-nav, .kset-rail-nav) [data-sec="shortcuts"]')?.click()); await p.waitForTimeout(500);
      ok(`${L} kept after a reload`, await p.evaluate(() => /Q/.test(document.querySelector('#shortcuts .kt-key-row[data-action="mute"] .kt-key-chips')?.textContent ?? '')));
      // (A key another action has: the conflict said, with Swap and Cancel; Cancel leaves both.)
      await p.evaluate(() => document.querySelector('#shortcuts .kt-key-row[data-action="mute"] .kt-key-chip:not(.add)')?.click()); await p.waitForTimeout(200); await p.keyboard.press('KeyF'); await p.waitForTimeout(400);
      const cf = await p.evaluate(() => { const w = document.querySelector('#shortcuts .kt-key-row[data-action="mute"] .kt-keys-conflict'); return w ? { text: w.textContent, swap: !!w.querySelector('[data-act="swap"]'), cancel: !!w.querySelector('[data-act="cancel"]'), waits: !!document.querySelector('#shortcuts .kt-key-row[data-action="mute"] .kt-key-chip.capturing'), sheet: !!document.querySelector('.sheet') } : null; });
      ok(`${L} conflict said in the row (another player's): «F is used for Full screen», Swap and Cancel, the key still asked for, no sheet`, !!cf && /\bF\b/.test(cf.text) && /Full screen/i.test(cf.text) && cf.swap && cf.cancel && cf.waits && !cf.sheet, cf); await shot(p, 'settings-conflict');
      await p.keyboard.press('Escape'); await p.waitForTimeout(300);
      ok(`${L} Escape: the warning and the capture gone, both keys as they were`, await p.evaluate(() => !document.querySelector('.kt-keys-conflict, .kt-key-chip.capturing') && /Q/.test(document.querySelector('#shortcuts .kt-key-row[data-action="mute"] .kt-key-chips')?.textContent ?? '')));
      await p.evaluate(() => document.querySelector('#shortcuts .kt-key-row[data-action="mute"] [data-act="reset"]')?.click()); await p.waitForTimeout(300);
      ok(`${L} Reset puts M back`, await p.evaluate(() => /\bM\b/.test(document.querySelector('#shortcuts .kt-key-row[data-action="mute"] .kt-key-chips')?.textContent ?? '') && !(JSON.parse(localStorage.getItem('kt.player.keys') || '{}').mute)));
      // (Typing in the search field types; no key is captured.)
      await p.click('#shortcuts .kt-keys-box input[type="search"]'); await p.keyboard.type('tf'); await p.waitForTimeout(300);
      ok(`${L} typing in the search field types (no capture, filtered)`, await p.evaluate(() => document.querySelector('#shortcuts input[type="search"]').value === 'tf' && !document.querySelector('.kt-key-chip.capturing')));
      // (Settings left with the mouse while a chip waits for a key: the next key types where it is meant to, no shortcut changed.)
      await p.fill('#shortcuts input[type="search"]', ''); await p.waitForSelector('#shortcuts .kt-key-row[data-action="mute"] .kt-key-chip:not(.add)');
      const keysWas = await p.evaluate(() => localStorage.getItem('kt.player.keys'));
      await p.evaluate(() => document.querySelector('#shortcuts .kt-key-row[data-action="mute"] .kt-key-chip:not(.add)')?.click()); await p.waitForSelector('#shortcuts .kt-key-chip.capturing');
      await p.evaluate(() => { location.hash = '#/'; }); await p.waitForFunction(() => !document.querySelector('#shortcuts'), null, { timeout: 5000 }).catch(() => undefined);
      await p.evaluate(() => { const i = document.createElement('input'); i.id = 'kt-test-type'; document.body.append(i); i.focus(); }); await p.keyboard.type('zq'); await p.waitForFunction(() => document.querySelector('#kt-test-type')?.value === 'zq', null, { timeout: 1500 }).catch(() => undefined);
      const left = await p.evaluate(() => ({ gone: !document.querySelector('#shortcuts'), typed: document.querySelector('#kt-test-type')?.value, keys: localStorage.getItem('kt.player.keys') }));
      ok(`${L} Settings left while a chip waits: the next keys type, no shortcut changed`, left.gone && left.typed === 'zq' && left.keys === keysWas, left);
    } else {
      const rtl = await p.evaluate(() => { const rows = [...document.querySelectorAll('#shortcuts .kt-key-row')]; const ends = new Set(rows.map((r) => Math.round(r.querySelector('.kt-key-chips').getBoundingClientRect().left))); const starts = new Set(rows.map((r) => Math.round(r.querySelector('.grow').getBoundingClientRect().right))); return { rtl: document.documentElement.dir === 'rtl', ends: ends.size, starts: starts.size }; });
      ok(`${L} RTL: names on the right in one column, keys in one column`, rtl.rtl && rtl.ends === 1 && rtl.starts === 1, rtl);
    }
    ok(`${L} no page errors`, !p.errs.length, p.errs); await ctx.close();
  }
  { const { ctx, p } = await ctxOf('en', 'pc', 'light'); await p.goto(`http://127.0.0.1:${port}/#/settings/shortcuts`); await p.waitForSelector('#shortcuts', { timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(600); await shot(p, 'settings-shortcuts-en-light'); await ctx.close(); }
  { const { ctx, p } = await ctxOf('en', 'phone'); await p.goto(`http://127.0.0.1:${port}/#/settings`); await p.waitForSelector('.settings-view', { timeout: 15000 }); await p.waitForTimeout(800);
    // (keys-android: a keyboard, a TV box's remote or a controller drives the phone's player, so its Shortcuts section is
    // there — the player's keys only: none of the app's computer keys, none of Windows' RTX/HDR — androidplay.cjs.)
    const ph = await p.evaluate(() => { const r = [...document.querySelectorAll('#shortcuts .kt-key-row')]; return { tables: [...new Set(r.map((x) => x.dataset.table))], acts: r.map((x) => x.dataset.action) }; });
    ok('phone: the Shortcuts section has the player\'s keys only (no app table, no Windows-only rows)', ph.tables.join() === 'player' && ph.acts.includes('playPause') && !ph.acts.some((x) => /^(rtxHdr|rtxVsr|hdrToSdr)$/.test(x)), ph); await ctx.close(); }
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
