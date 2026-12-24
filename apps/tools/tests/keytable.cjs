// node tests/keytable.cjs: the player's key table (src/player/keyTable.ts, PL1) and the A/B strip's rules
// (src/player/abStrip.ts) — defaults (the old keys kept, the new picture and clip keys), a key changed, a conflict
// said and swapped, a key cleared, Reset one and all, the keys the system or the app keep refused, the physical key
// matched whatever the layout (an Arabic layout's event), PrintScreen; A, B (only after A), clear (twice: close), the
// clip only with both set; the old A|B pill's place read as the strip's first.
const esbuild = require('esbuild'); const path = require('node:path');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
const load = (f) => { const o = esbuild.buildSync({ entryPoints: [path.join(__dirname, '..', f)], bundle: true, write: false, format: 'cjs', platform: 'node' }); const m = {}; new Function('module', 'exports', o.outputFiles[0].text)(m, m.exports = {}); return m.exports; };
const store = new Map(); global.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const K = load('src/player/keyTable.ts'); const A = load('src/player/abStrip.ts'); const S = load('src/player/floatStrip.ts');
const ev = (o) => ({ ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...o });
// ---- defaults
const d = K.keysOf({});
ok('old keys kept: Space/K, ←/→, , and ., S, A, I/O', d.playPause.includes('Space') && d.playPause.includes('KeyK') && d.seekBack.includes('ArrowLeft') && d.frameBack[0] === 'Comma' && d.frameFwd[0] === 'Period' && d.savePicture.includes('KeyS') && d.abLoop[0] === 'KeyA' && d.setA[0] === 'KeyI' && d.setB[0] === 'KeyO');
ok('new: PrintScreen saves, Shift+PrintScreen without subtitles, Ctrl+PrintScreen the sheet', d.savePicture.includes('PrintScreen') && d.savePictureClean[0] === 'Shift+PrintScreen' && d.shotSheet[0] === 'Ctrl+PrintScreen');
ok('new: Ctrl+T a clip, Ctrl+Shift+T Capture, Ctrl+Shift+F the floating strip, \\ clears A/B', d.clipMark[0] === 'Ctrl+KeyT' && d.captureScenes[0] === 'Ctrl+Shift+KeyT' && d.frameStrip[0] === 'Ctrl+Shift+KeyF' && d.clearAb[0] === 'Backslash');
ok('the subtitles toggles have keys (KEYS1: every action a key)', d.toggleShotSubs[0] === 'Ctrl+Shift+KeyS' && d.toggleClipSubs[0] === 'Ctrl+Shift+KeyC');
const all = Object.entries(d).flatMap(([id, ks]) => ks.map((k) => `${k}`)); ok('no default key used twice', new Set(all).size === all.length, all.filter((k, i) => all.indexOf(k) !== i));
ok('every action is in one of the five groups', K.KEY_ACTIONS.every((a) => K.KEY_GROUPS.includes(a.group)));
// ---- events → combos (layout independent)
ok('an Arabic layout\'s «س» on the S key is KeyS → save a picture', K.actionFor(K.comboOf(ev({ key: 'س', code: 'KeyS' }))) === 'savePicture');
ok('an Arabic layout\'s «و» on the comma key steps a frame back', K.actionFor(K.comboOf(ev({ key: 'و', code: 'Comma' }))) === 'frameBack');
ok('Ctrl+T on any layout', K.comboOf(ev({ key: 'ف', code: 'KeyT', ctrlKey: true })) === 'Ctrl+KeyT');
ok('PrintScreen by name, Shift too', K.comboOf(ev({ key: 'PrintScreen', code: 'PrintScreen' })) === 'PrintScreen' && K.comboOf(ev({ key: 'PrintScreen', code: 'PrintScreen', shiftKey: true })) === 'Shift+PrintScreen');
ok('arrows by name, a modifier alone is nothing', K.comboOf(ev({ key: 'ArrowLeft', code: 'ArrowLeft' })) === 'ArrowLeft' && K.comboOf(ev({ key: 'Shift', code: 'ShiftLeft', shiftKey: true })) === null);
ok('digits seek by tenths (fixed)', K.actionFor('Digit3') === 'seekPercent' && K.KEY_ACTIONS.find((a) => a.id === 'seekPercent').fixed);
ok('labels read well', K.comboLabel('Ctrl+Shift+KeyT') === 'Ctrl+Shift+T' && K.comboLabel('Comma') === ',' && K.comboLabel('PrintScreen') === 'PrtSc');
// ---- changing keys
let c = {};
let r = K.rebind(c, 'savePicture', 'F8', 0); ok('a key changed', r.custom.savePicture[0] === 'F8' && K.actionFor('F8', r.custom) === 'savePicture' && K.actionFor('KeyS', r.custom) === null);
c = r.custom; r = K.rebind(c, 'savePicture', 'KeyM', 0); ok('a conflict is said, nothing changed', r.conflict === 'mute' && r.custom === c);
c = K.swap(c, 'savePicture', 'KeyM', 0, 'mute'); ok('swapped: the other action gets the old key', K.actionFor('KeyM', c) === 'savePicture' && K.actionFor('F8', c) === 'mute');
r = K.rebind(c, 'mute', 'Ctrl+KeyW'); ok('a system key refused with its reason', r.reserved === 'scReservedSystem');
ok('Undo/Redo and the app\'s keys refused', K.rebind(c, 'mute', 'Ctrl+KeyZ').reserved === 'scReservedUndo' && K.rebind(c, 'mute', 'Escape').reserved === 'scReservedApp');
c = K.clearKey(c, 'mute', 0); ok('a key cleared', !K.keysOf(c).mute.includes('F8'));
c = K.rebind(c, 'toggleShotSubs', 'Ctrl+KeyU').custom; ok('a key given to an action with none', K.actionFor('Ctrl+KeyU', c) === 'toggleShotSubs');
c = K.resetKey(c, 'savePicture'); ok('Reset one: its defaults back', K.keysOf(c).savePicture.join() === d.savePicture.join());
K.saveKeys(c); ok('kept on this device', JSON.stringify(K.loadKeys()) === JSON.stringify(c)); K.saveKeys({}); ok('Reset all: nothing kept', !store.has(K.STORE) && K.keysOf(K.loadKeys()).mute[0] === 'KeyM');
ok('the tooltip text follows the keys in force', K.keyHint('clipMark', {}) === 'Ctrl+T' && K.keyHint('clipMark', { clipMark: ['F9'] }) === 'F9');
// ---- the A/B strip's rules
let m = { a: null, b: null };
ok('B before A: refused', A.setB(m, 5).ok === false);
m = A.setA(m, 10); ok('A set', m.a === 10 && m.b === null);
// (Cutter, 0.26.5 — the rule changed on purpose: B before A's time SWAPS the two (A becomes the earlier); B too close to A is still refused.)
{ const sw = A.setB(m, 9); ok('B before A\'s time: the two swapped', sw.ok === true && sw.marks.a === 9 && sw.marks.b === 10); }
ok('B too close to A: refused', A.setB(m, 10.05).ok === false);
ok('the clip not yet', A.canCut(m) === false);
m = A.setB(m, 14).marks; ok('B set; the clip possible', m.b === 14 && A.canCut(m));
ok('A moved past B drops B', A.setA(m, 15).b === null && A.setA(m, 12).b === 14);
let cl = A.clearAb(m); ok('× clears both, the strip stays', cl.marks.a === null && cl.marks.b === null && !cl.close);
ok('× again with nothing set: the strip closes', A.clearAb(cl.marks).close === true);
// ---- the strip's place: the old pill's read first, its own after
store.set(A.LEGACY_AB_POS, JSON.stringify({ x: 0.7, y: 0.3 }));
ok('the old A|B pill\'s place is the strip\'s first', JSON.stringify(S.savedPos('ab', true, A.LEGACY_AB_POS)) === JSON.stringify({ x: 0.7, y: 0.3 }));
store.set('kt.player.strip.ab.p', JSON.stringify({ x: 0.1, y: 0.5 }));
ok('then its own, per orientation', S.savedPos('ab', true, A.LEGACY_AB_POS).x === 0.1 && S.savedPos('ab', false, A.LEGACY_AB_POS).x === 0.7);
const cp = S.clampPos(-50, 2000, 200, 56, { width: 412, height: 915 }, { top: 32, bottom: 24, left: 8, right: 8 });
ok('kept inside the safe area', cp.x === 8 && cp.y === 915 - 56 - 24, cp);
// ---- the app's own keys (ui/appKeyTable.ts, H15a/H15b)
const AK = load('src/ui/appKeyTable.ts');
ok('app: / the search field, Ctrl+K the command box, ? the keys, Ctrl+, Settings, F11 full screen', AK.appActionFor('Slash').id === 'focusSearch' && AK.appActionFor('Ctrl+KeyK').id === 'commandBox' && AK.appActionFor('Shift+Slash').id === 'showKeys' && AK.appActionFor('Ctrl+Comma').id === 'openSettings' && AK.appActionFor('F11').id === 'fullscreen');
ok('app: Ctrl+Tab next place, Ctrl+Shift+Tab the one before', AK.appActionFor(K.comboOf(ev({ key: 'Tab', code: 'Tab', ctrlKey: true }))).id === 'nextPlace' && AK.appActionFor(K.comboOf(ev({ key: 'Tab', code: 'Tab', ctrlKey: true, shiftKey: true }))).id === 'prevPlace');
const g3 = AK.appActionFor(K.comboOf(ev({ key: '3', code: 'Digit3', ctrlKey: true }))); ok('app: Ctrl+3 the third place; Ctrl+0 the size back', g3.id === 'goPlace' && g3.n === 3 && AK.appActionFor('Ctrl+Digit0').id === 'scaleReset', g3);
ok('app: Ctrl+= and Ctrl+- the size (the numpad too)', AK.appActionFor('Ctrl+Equal').id === 'scaleUp' && AK.appActionFor('Ctrl+NumpadSubtract').id === 'scaleDown');
let ac = AK.appRebind({}, 'goPlace', 'Alt+Digit5').custom; ok('app: the places moved to Alt+digit', AK.appActionFor('Alt+Digit7', ac).n === 7 && AK.appActionFor('Ctrl+Digit7', ac) === null && AK.appComboLabel(ac.goPlace[0]) === 'Alt+1–9', ac);
ok('app: a plain letter refused, a digit only for the places', AK.appRebind({}, 'openSearch', 'KeyQ').reserved === 'akNeedsMod' && AK.appRebind({}, 'goPlace', 'Ctrl+KeyJ').reserved === 'akNeedsDigit');
const conf = AK.appRebind({}, 'openSearch', 'Ctrl+Comma'); ok('app: a conflict said, then swapped', conf.conflict === 'openSettings' && AK.appKeysOf(AK.appSwap({}, 'openSearch', 'Ctrl+Comma', 0, 'openSettings')).openSettings[0] === 'Ctrl+Shift+KeyK');
AK.saveAppKeys(ac); ok('app: kept on this device, apart from the player\'s', /Alt\+Digit/.test(store.get('kt.app.keys')) && AK.loadAppKeys().goPlace[0] === 'Alt+Digit'); AK.saveAppKeys({}); ok('app: none kept when all are back', !store.has('kt.app.keys'));
ok('app: sizes step through the list and back to 100', AK.scaleStep(100, 1) === 110 && AK.scaleStep(100, -1) === 90 && AK.scaleStep(125, 1) === 125 && AK.scaleStep(75, -1) === 75 && AK.scaleStep(95, 1) === 100 && AK.scaleStep(110, 0) === 100);
ok('app: a single Ctrl+digit is the places\' key (said as a conflict, both ways)', AK.appRebind({}, 'openSearch', 'Ctrl+Digit5').conflict === 'goPlace' && AK.appRebind({ openSearch: ['Alt+Digit3'] }, 'goPlace', 'Alt+Digit7').conflict === 'openSearch');
ok('app: swapped with the places, no single key left to them', JSON.stringify(AK.appSwap({ openSearch: ['Alt+Digit3'] }, 'goPlace', 'Alt+Digit', 0, 'openSearch')) === '{"openSearch":[],"goPlace":["Alt+Digit"]}');
const ad = Object.values(AK.appKeysOf({})).flat(); ok('app: no default key twice', new Set(ad).size === ad.length);
console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
