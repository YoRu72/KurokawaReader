// node tests/pcchrome.cjs: when the player's bars show and hide (src/player/chromeVis.ts), on a fake clock. A computer:
// hidden 1.8 s after the last mouse move while playing, 4.5 s while paused, 1 s after a click that resumed; at once when
// the pointer leaves the window while playing or the window loses focus; held open while a menu is open, the pointer is
// on the seek bar or a float, while scrubbing; a play or pause by key hides them when «Show controls when pausing with
// the keyboard» is off; the pointer hidden over the playing picture with them; nothing shown while locked. A phone:
// «Controls hide after», never hidden by the timer while paused, a tap hides them.
const esbuild = require('esbuild'); const path = require('node:path');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
// ---- a fake clock and event targets
let now = 0; let seq = 0; const timers = new Map();
const target = () => { const ls = {}; return { addEventListener: (t, f) => { (ls[t] ??= []).push(f); }, removeEventListener: (t, f) => { ls[t] = (ls[t] || []).filter((x) => x !== f); }, fire: (t, e = {}) => { for (const f of [...(ls[t] || [])]) f({ type: t, ...e }); }, count: () => Object.values(ls).reduce((a, x) => a + x.length, 0) }; };
const win = target(); const doc = target(); let sheetOpen = false; const mos = [];
global.window = Object.assign(win, { setTimeout: (f, ms) => { const id = ++seq; timers.set(id, { at: now + ms, f }); return id; }, clearTimeout: (id) => timers.delete(id) });
global.document = Object.assign(doc, { body: {}, querySelector: (q) => (q === 'body > .sheet' && sheetOpen ? {} : null) });
global.MutationObserver = class { constructor(f) { this.f = f; mos.push(this); } observe() { this.on = true; } disconnect() { this.on = false; } };
const tick = (ms) => { const end = now + ms; for (;;) { const due = [...timers.entries()].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!due) break; now = due[1].at; timers.delete(due[0]); due[1].f(); } now = end; };
const load = (f) => { const o = esbuild.buildSync({ entryPoints: [path.join(__dirname, '..', f)], bundle: true, write: false, format: 'cjs', platform: 'node' }); const m = {}; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports = {}, require); return m.exports; };
const V = load('src/player/chromeVis.ts');

function make(o = {}) {
  const st = { playing: true, locked: false, pip: false, kbShows: true, shown: true, shows: 0, hides: 0 };
  const cls = new Set(); const root = Object.assign(target(), { classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)), contains: (c) => cls.has(c) } });
  const offs = []; const listen = (t, type, fn, opts) => { t.addEventListener(type, fn, opts); offs.push(() => t.removeEventListener(type, fn, opts)); };
  const vis = V.chromeVis({ pc: o.pc !== false, root, listen, playing: () => st.playing, locked: () => st.locked, pip: () => st.pip, phoneMs: () => 2000, keyboardPauseShows: () => st.kbShows,
    show: () => { st.shown = true; st.shows++; }, hide: () => { st.shown = false; st.hides++; } });
  return { st, vis, root, cls, off: () => { vis.stop(); offs.forEach((f) => f()); } };
}
const fresh = (o) => { now = 0; timers.clear(); return make(o); };

ok('the timings are another player\'s', V.CHROME_HIDE_MS_PLAYING === 1800 && V.CHROME_HIDE_MS_PAUSED === 4500 && V.CHROME_HIDE_MS_RESUME === 1000);
// ---- a computer
{ const { st, vis, cls, off } = fresh();
  vis.wake(); tick(1799); ok('PC playing: still shown at 1.799 s', st.shown); tick(1); ok('PC playing: hidden at 1.8 s', !st.shown);
  ok('PC playing and hidden: the pointer hidden (idle)', cls.has('idle'));
  win.fire('mousemove'); ok('PC: a mouse move shows them, the pointer back', st.shown && !cls.has('idle'));
  tick(1000); win.fire('mousemove'); tick(1000); ok('PC: each move starts the wait again', st.shown); tick(800); ok('… hidden 1.8 s after the last move', !st.shown);
  st.playing = false; vis.playChanged(); ok('PC: paused (by the mouse) shows them', st.shown && !cls.has('idle'));
  tick(4400); ok('PC paused: still shown at 4.4 s', st.shown); tick(100); ok('PC paused: hidden at 4.5 s', !st.shown); ok('PC paused and hidden: the pointer stays', !cls.has('idle'));
  // (a click that resumed: 1 s)
  win.fire('mousemove'); vis.resumeHide(); st.playing = true; vis.playChanged(); tick(999); ok('PC: shown 0.999 s after a click resumed', st.shown); tick(1); ok('PC: hidden 1 s after a click resumed', !st.shown);
  win.fire('mousemove'); tick(1799); ok('PC: the 1 s wait once only — 1.8 s after the next move', st.shown); tick(1); ok('… then hidden', !st.shown);
  off(); ok('PC: every listener taken off when the player closes', win.count() === 0 && doc.count() === 0 && mos.every((m) => !m.on), [win.count(), doc.count()]); }
// ---- the keyboard
{ const { st, vis, off } = fresh();
  vis.wake(); win.fire('keydown'); st.playing = false; vis.playChanged(); ok('PC: paused by key, setting on — shown', st.shown && vis.keyboard()); tick(4500); ok('… hidden 4.5 s later', !st.shown);
  st.kbShows = false; win.fire('mousemove'); win.fire('keydown'); st.playing = true; vis.playChanged(); ok('PC: resumed by key, setting off — hidden at once', !st.shown);
  win.fire('keydown'); st.playing = false; vis.playChanged(); ok('PC: paused by key, setting off — stays hidden', !st.shown);
  win.fire('pointerdown'); st.playing = true; vis.playChanged(); ok('PC: played by a click with the setting off — shown (the last input was the mouse)', st.shown && !vis.keyboard());
  off(); }
// ---- leaving the window, the focus
{ const { st, vis, off } = fresh();
  vis.wake(); doc.fire('mouseout', { relatedTarget: {} }); ok('PC: a move between elements hides nothing', st.shown);
  doc.fire('mouseout', { relatedTarget: null }); ok('PC: the pointer out of the window while playing — hidden at once', !st.shown);
  win.fire('mousemove'); st.playing = false; doc.fire('mouseout', { relatedTarget: null }); ok('PC: out of the window while paused — still shown', st.shown);
  win.fire('blur'); ok('PC: the window losing focus — hidden at once', !st.shown);
  off(); }
// ---- holds
{ const { st, vis, root, off } = fresh();
  vis.wake(); sheetOpen = true; mos.at(-1).f(); tick(10000); ok('PC: a menu open — never hidden', st.shown && vis.held());
  doc.fire('mouseout', { relatedTarget: null }); ok('PC: a menu open — not hidden leaving the window', st.shown);
  sheetOpen = false; mos.at(-1).f(); tick(1799); ok('PC: the menu closed — shown 1.799 s on', st.shown); tick(1); ok('… hidden at 1.8 s', !st.shown);
  vis.hold('seek', true); ok('PC: the pointer on the seek bar shows them', st.shown); tick(10000); doc.fire('mouseout', { relatedTarget: null }); ok('PC: held while on the seek bar (timer and leaving)', st.shown);
  vis.hold('seek', false); tick(1800); ok('PC: off the seek bar — hidden 1.8 s later', !st.shown);
  vis.hold('scrub', true); tick(10000); ok('PC: held while scrubbing', st.shown); vis.hold('scrub', false); tick(1800); ok('… hidden 1.8 s after', !st.shown);
  const over = (cls) => ({ pointerType: 'mouse', target: { closest: (q) => (q.split(', ').includes(cls) ? {} : null) } });
  win.fire('mousemove'); root.fire('pointerover', over('.kt-fstrip')); tick(10000); ok('PC: held while the pointer is on a float strip', st.shown);
  root.fire('pointerover', over('.kt-stage')); tick(1800); ok('PC: off the strip — hidden 1.8 s later', !st.shown);
  win.fire('mousemove'); root.fire('pointerover', over('.kt-framepad')); root.fire('pointerout', { relatedTarget: null }); tick(1800); ok('PC: the pointer gone from the window releases the float\'s hold', !st.shown);
  off(); }
// ---- locked, floating window
{ const { st, vis, off } = fresh();
  vis.wake(); tick(1800); st.locked = true; win.fire('mousemove'); ok('PC locked: a mouse move shows nothing', !st.shown);
  st.locked = false; st.pip = true; win.fire('mousemove'); ok('PC in the floating window: a mouse move shows nothing', !st.shown);
  off(); }
// ---- a phone
{ const { st, vis, cls, off } = fresh({ pc: false });
  vis.schedule(); tick(1999); ok('phone: shown until «Controls hide after» (2 s)', st.shown); tick(1); ok('phone: hidden at 2 s', !st.shown); ok('phone: no pointer class', !cls.has('idle'));
  win.fire('mousemove'); ok('phone: no mouse listeners', !st.shown);
  st.playing = false; vis.playChanged(); tick(60000); ok('phone: paused — shown, never hidden by the timer', st.shown);
  vis.hide(true); ok('phone: a tap hides them while paused', !st.shown);
  st.playing = true; vis.wake(); vis.hold('scrub', true); tick(60000); ok('phone: held while scrubbing', st.shown); vis.hold('scrub', false); tick(2000); ok('phone: hidden 2 s after the scrub', !st.shown);
  vis.wake(); st.locked = true; tick(2000); ok('phone: the timer hides nothing on a locked screen', st.shown);
  st.shown = false; st.playing = false; vis.playChanged(); vis.wake(); ok('phone locked: a pause (headset, call, the end) shows nothing', !st.shown);
  off(); }
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
