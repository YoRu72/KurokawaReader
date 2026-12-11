// node tests/playercontrols.cjs: the player's control registry (src/player/controls.ts) — every tool once, the bar's
// order (a portrait screen's tools after it, the separate A/B beside Frames/A-B), a computer's slots in today's order
// (left: lock, transport, volume; right: +85, speed, Frames/A-B, Trim, Fit, capture, PiP, tools grid, full screen),
// each id in one slot, hidden places left out; a control's actions go through the PlayerApi.
const esbuild = require('esbuild'); const path = require('node:path');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
const store = new Map(); global.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
global.window = global; global.document = { documentElement: { classList: { contains: () => false }, lang: 'en', dir: 'ltr' }, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] }; global.navigator = global.navigator ?? {};
const load = (f) => { const o = esbuild.buildSync({ entryPoints: [path.join(__dirname, '..', f)], bundle: true, write: false, format: 'cjs', platform: 'node', loader: { '.css': 'empty', '.woff2': 'empty', '.ttf': 'empty' } }); const m = {}; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports = {}, require); return m.exports; };
const C = load('src/player/controls.ts'); const P = load('src/player/prefs.ts');
const D = P.DEFAULT_PREFS;
// ---- the bar
ok('bar: the default tools in order', C.barIds(D, false).join() === 'skip,speed,frames,cut,aspect,shot,pip', C.barIds(D, false));
ok('bar: a portrait screen\'s own tools after the bar\'s', C.barIds({ ...D, portraitTools: ['zoom'] }, true).join() === 'skip,speed,frames,cut,aspect,shot,pip,zoom' && !C.barIds({ ...D, portraitTools: ['zoom'] }, false).includes('zoom'));
ok('bar: «Separate A/B button» right after Frames/A-B', C.barIds({ ...D, abSeparate: true }, false).join() === 'skip,speed,frames,ab,cut,aspect,shot,pip');
ok('bar: separate A/B at the end with no Frames/A-B, never twice', C.barIds({ ...D, bar: ['speed'], abSeparate: true }, false).join() === 'speed,ab' && C.barIds({ ...D, bar: ['ab', 'frames'], abSeparate: true }, false).join() === 'ab,frames');
// ---- a computer's slots
const L = C.pcLayout(D); const ids = (s) => C.controlsInSlot(L, s).map((c) => c.id).join();
ok('PC bottom-left: lock, back, play, forward, volume (prev/next only with a list)', ids('bottom-left') === 'lock,prev,seek-back,play-pause,seek-forward,next,volume', ids('bottom-left'));
ok('PC bottom-right: your buttons, +85, speed, Frames/A-B, Trim, Fit, capture, PiP, tools grid, full screen', ids('bottom-right') === 'custom,skip,speed,frames,cut,aspect,shot,pip,tools-grid,fullscreen', ids('bottom-right'));
ok('PC top: back and title; the top tools (chapters), subtitles, audio, batch, the clock, More', ids('top-left') === 'back,title' && ids('top-right') === 'chapters,subs-menu,audio-menu,batch,clock,more', ids('top-right'));
ok('PC seek row: the times either side', ids('seek-leading') === 'time-start' && ids('seek-trailing') === 'time-end' && ids('bottom-center') === '');
ok('PC: each id in exactly one slot', new Set(L.map((c) => c.id)).size === L.length);
// (Saved layouts: a tool in both the top tools and the bar, a tool that is a fixed part here (lock, volume), the same
// tool twice, the separate A/B: each id still placed once — a fixed part keeps its own place, else the first.)
const once = (L) => { const seen = new Map(); for (const c of L) seen.set(c.id, (seen.get(c.id) ?? 0) + 1); return [...seen].filter(([, n]) => n > 1).map(([id]) => id); };
const SAVED = [{ ...D, topTools: ['pip', 'chapters'], bar: ['pip', 'speed'] }, { ...D, bar: ['lock', 'volume', 'speed', 'speed', 'fullscreen'] }, { ...D, topTools: ['ab', 'more', 'clock'], bar: ['frames'], abSeparate: true }, { ...D, topTools: undefined, bar: [] }, { ...D, portraitTools: ['zoom'], bar: ['zoom', 'tools-grid', 'custom'] }];
const dup = SAVED.map((p) => once(C.pcLayout(p))); ok('PC: saved layouts — each id in exactly one slot', dup.every((d) => !d.length), dup);
const L1 = C.pcLayout(SAVED[0]), L2 = C.pcLayout(SAVED[1]);
ok('PC: a tool in the top tools and the bar stays at the top; a fixed part keeps its own slot', L1.find((c) => c.id === 'pip').slot === 'top-right' && L2.find((c) => c.id === 'lock').slot === 'bottom-left' && L2.find((c) => c.id === 'volume').slot === 'bottom-left' && C.controlsInSlot(L2, 'bottom-right').map((c) => c.id).join() === 'custom,speed,tools-grid,fullscreen', C.controlsInSlot(L2, 'bottom-right'));
ok('PC: the bar\'s prefs move the right group', C.controlsInSlot(C.pcLayout({ ...D, bar: ['pip', 'speed'] }), 'bottom-right').map((c) => c.id).join() === 'custom,pip,speed,tools-grid,fullscreen');
ok('controlsInSlot: hidden left out, by order', C.controlsInSlot([{ id: 'a', slot: 'top-left', order: 5 }, { id: 'b', slot: 'top-left', order: 1 }, { id: 'c', slot: 'top-left', order: 0, hidden: true }], 'top-left').map((c) => c.id).join() === 'b,a');
// ---- the registry over a PlayerApi
const calls = []; const st = { repeat: 'off', flipH: false, a: null, b: null, strip: false, pad: null };
const api = new Proxy({ src: { name: 'Show' }, video: { currentTime: 12 }, mpv: null, root: null,
  speed: () => 1.5, aspectName: () => 'Fit', repeat: () => st.repeat, setRepeat: (m) => { st.repeat = m; }, flip: (a) => { st.flipH = !st.flipH; calls.push('flip:' + a); }, flipped: () => st.flipH,
  abMarks: () => ({ a: st.a, b: st.b }), abPress: () => { if (st.a === null) st.a = 1; else if (st.b === null) st.b = 2; else st.a = st.b = null; calls.push('abPress'); }, markerOn: () => false, abStripOn: () => st.strip, toggleAbStrip: (on) => { st.strip = on; calls.push('strip:' + on); },
  framePad: () => st.pad, frameStripOn: () => false, chapters: () => [], canPip: () => false, statsOn: () => false, sleepOn: () => false,
}, { get: (o, k) => (k in o ? o[k] : (...a) => { calls.push(`${String(k)}${a.length ? ':' + a.filter((x) => x !== undefined).join(',') : ''}`); }) });
const T = C.toolControls(api); const by = (id) => T.find((x) => x.id === id);
ok('every tool once', new Set(T.map((x) => x.id)).size === T.length && T.length === 32, T.length);
ok('every bar default is a tool', D.bar.every((id) => by(id)) && (D.topTools ?? []).every((id) => by(id)));
ok('chips: speed, Fit, +85, A/B read what they set', by('speed').chip.text() === '1.5×' && by('aspect').chip.text() === 'Fit' && by('skip').chip.text() === `+${D.skipAmount}` && by('ab').chip.text() === 'A/B');
calls.length = 0; by('repeat').run(); ok('repeat: off → one, said, redrawn', st.repeat === 'one' && /^flash:./.test(calls[0]) && calls[1] === 'redraw' && calls.length === 2, calls);
calls.length = 0; by('flipH').run(); ok('flip: through the API, redrawn', calls.join() === 'flip:h,redraw' && by('flipH').on());
calls.length = 0; by('ab').chip.run(); ok('A/B chip: A set, the strip opened', st.a === 1 && calls.join() === 'abPress,strip:true', calls);
by('ab').chip.run(); by('ab').chip.run(); ok('A/B chip: third press clears, the strip closed (marker off)', st.a === null && st.strip === false);
calls.length = 0; by('chapters').run(); ok('chapters with none: the bookmarks', calls.join() === 'sheet:bookmarks', calls);
calls.length = 0; by('shot').run(); ok('camera: the shot pad', calls.join() === 'toggleFramePad:true,shot', calls);
ok('held: Frames/A-B the chooser anywhere; camera and A/B only on a bar', !!by('frames').hold && !!by('shot').barHold && !!by('ab').barHold && !by('shot').hold);
ok('tooltips name the keys of the camera, scissors and Capture', by('shot').keyId === 'savePicture' && by('cut').keyId === 'clipMark' && by('capture').keyId === 'captureScenes');
ok('PiP only where it works', by('pip').show() === false);
ok('download: only for an online video (a link, not a task, not a file on the disk)', by('download').show() === false && C.toolControls({ ...api, src: { name: 'S', origin: { url: 'https://x.test/v' } } }).find((x) => x.id === 'download').show() === true && C.toolControls({ ...api, src: { name: 'S', origin: { url: 'https://x.test/v' }, localPath: '/v.mkv' } }).find((x) => x.id === 'download').show() === false);
console.log(fails ? `${fails} failed` : 'all ok'); process.exit(fails ? 1 : 0);
