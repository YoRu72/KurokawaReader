// node tests/playercontrols.cjs: the player's control registry (src/player/controls.ts) — every tool once, the bar's
// order (a portrait screen's tools after it, the separate A/B beside Frames/A-B), a computer's slots in today's order
// (left: lock, transport, volume; right: +85, speed, Frames/A-B, Trim, Fit, capture, PiP, tools grid, full screen),
// each id in one slot, hidden places left out; a control's actions go through the PlayerApi.
// A phone's row in the page: every default bar tool in the row at 360 and 412 px upright (the row scrolls sideways), en and ar.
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
// ---- a computer's layout saved per slot (src/player/pcSlots.ts) and the shells
const S = load('src/player/pcSlots.ts');
const Lc = C.classicLayout(D); const idsOf = (L, s) => C.controlsInSlot(L, s).map((c) => c.id).join();
ok('slots: no saved layout — the classic one from the bar', S.layoutKey(C.pcLayout({ ...D, pcSlots: undefined })) === S.layoutKey(Lc));
let Lm = S.placeControl(Lc, 'volume', 'top-left', 'title'); Lm = S.placeControl(Lm, 'pip', 'bottom-center', null); Lm = S.placeControl(Lm, 'zoom', 'seek-leading', 'time-start');
ok('slots: any part or tool to any slot, before another or at the end', idsOf(Lm, 'top-left') === 'back,volume,title' && idsOf(Lm, 'bottom-center') === 'pip' && idsOf(Lm, 'seek-leading') === 'zoom,time-start' && !idsOf(Lm, 'bottom-left').includes('volume') && !idsOf(Lm, 'bottom-right').includes('pip'), [idsOf(Lm, 'top-left'), idsOf(Lm, 'seek-leading')]);
const Ls = C.pcLayout({ ...D, pcSlots: Lm }); ok('slots: a saved layout is what the bars draw', idsOf(Ls, 'top-left') === 'back,volume,title' && idsOf(Ls, 'seek-leading') === 'zoom,time-start');
let Lh = S.placeControl(Lm, 'lock', 'hidden', null); Lh = S.placeControl(Lh, 'back', 'hidden', null); Lh = S.placeControl(Lh, 'tools-grid', 'hidden', null);
ok('slots: hidden is left out; back and the tools grid never hidden', !C.controlsInSlot(Lh, 'bottom-left').some((c) => c.id === 'lock') && idsOf(Lh, 'top-left').startsWith('back') && idsOf(Lh, 'bottom-right').includes('tools-grid'));
ok('slots: a hidden part shown again joins where it is dropped', idsOf(S.placeControl(Lh, 'lock', 'top-right', 'more'), 'top-right').endsWith('lock,more'));
ok('slots: moved one step either way within its slot', idsOf(S.moveInSlot(Lm, 'volume', -1), 'top-left') === 'volume,back,title' && idsOf(S.moveInSlot(Lm, 'volume', 1), 'top-left') === 'back,title,volume' && idsOf(S.moveInSlot(Lm, 'back', -1), 'top-left') === 'back,volume,title');
const bad = [{ id: 'volume', slot: 'nowhere', order: 1 }, { id: 'pip', slot: 'top-left', order: 5 }, { id: 'pip', slot: 'bottom-left', order: 1 }, null, { id: 'back', slot: 'bottom-center', order: 0, hidden: true }];
const Lb = S.sanitizeSlots(bad, Lc);
ok('slots: a damaged saved layout made whole (bad slot, a repeat, a lost part put back, back shown)', once(Lb).length === 0 && Lb.find((c) => c.id === 'pip').slot === 'top-left' && Lb.find((c) => c.id === 'volume').slot === 'bottom-left' && idsOf(Lb, 'bottom-center') === 'back' && S.FIXED_IDS.every((id) => Lb.some((c) => c.id === id)), Lb.length);
const shells = S.PRESET_IDS.map((id) => S.presetPlaces(id, Lc));
ok('shells: classic, centred, compact left and minimal — each id once, back and the tools grid shown in each', shells.every((L) => !once(L).length && C.controlsInSlot(L, 'top-left')[0].id === 'back' && L.some((c) => c.id === 'tools-grid' && !c.hidden)));
ok('shells: centred puts the transport in the middle; compact left starts with play; minimal hides the volume', idsOf(shells[1], 'bottom-center') === 'prev,seek-back,play-pause,seek-forward,next' && idsOf(shells[2], 'bottom-left').startsWith('play-pause,volume') && shells[3].find((c) => c.id === 'volume').hidden === true);
ok('profiles: read back with names, no repeats, layouts made whole', S.sanitizeProfiles([{ id: 'a', name: ' Mine ', places: Lm }, { id: 'a', name: 'twice', places: [] }, { id: 'b', name: '' }, { id: 'c', name: 'Bare', places: [] }], Lc).map((p) => `${p.name}:${p.places.length >= S.FIXED_IDS.length}`).join() === 'Mine:true,Bare:true');
ok('layoutKey: the same layout whatever the numbering', S.layoutKey(Lc.map((c) => ({ ...c, order: c.order * 3 })).reverse()) === S.layoutKey(Lc));
// ---- the registry over a PlayerApi
const calls = []; const st = { repeat: 'off', flipH: false, a: null, b: null, strip: false, pad: null };
const api = new Proxy({ src: { name: 'Show' }, video: { currentTime: 12 }, mpv: null, root: null,
  speed: () => 1.5, aspectName: () => 'Fit', repeat: () => st.repeat, setRepeat: (m) => { st.repeat = m; }, flip: (a) => { st.flipH = !st.flipH; calls.push('flip:' + a); }, flipped: () => st.flipH,
  abMarks: () => ({ a: st.a, b: st.b }), abPress: () => { if (st.a === null) st.a = 1; else if (st.b === null) st.b = 2; else st.a = st.b = null; calls.push('abPress'); }, markerOn: () => false, abStripOn: () => st.strip, toggleAbStrip: (on) => { st.strip = on; calls.push('strip:' + on); },
  framePad: () => st.pad, frameStripOn: () => false, chapters: () => [], canPip: () => false, statsOn: () => false, sleepOn: () => false,
}, { get: (o, k) => (k in o ? o[k] : (...a) => { calls.push(`${String(k)}${a.length ? ':' + a.filter((x) => x !== undefined).join(',') : ''}`); }) });
const T = C.toolControls(api); const by = (id) => T.find((x) => x.id === id);
ok('every tool once', new Set(T.map((x) => x.id)).size === T.length && T.length === 38, T.length);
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
// ---- a phone's row in the page (dist/, a stubbed Android): upright at 360 and 412 px the nine buttons are wider than the
// screen — every default bar tool stays in the row (none sent to the tools grid), each at least 48 px, left to right in
// Arabic too; the row starts at its left end, a finger's swipe scrolls it (not the page) and reveals the last one.
// Env: PLAYERCONTROLS_SHOTS=<dir> keeps pictures (deviceScaleFactor 2).
async function phoneRow() {
  const { chromium, devices } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const os = require('node:os'); const { execFileSync } = require('node:child_process');
  const DIST = path.join(__dirname, '..', 'dist'); const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-pctl-')); const SHOTS = process.env.PLAYERCONTROLS_SHOTS;
  try { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=25', '-t', '6', '-c:v', 'libvpx', '-b:v', '200k', path.join(MEDIA, 'clip.webm')]); }
  catch { console.log('ffmpeg not available - the phone row skipped'); return; }
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webm': 'video/webm' };
  const web = http.createServer((q, r) => { let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') u = '/index.html'; const f = u.startsWith('/media/') ? path.join(MEDIA, u.slice(7)) : path.join(DIST, u);
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'access-control-allow-origin': '*' }); fs.createReadStream(f).pipe(r); }).listen(0);
  const port = web.address().port; const BAR = D.bar.filter((id) => id !== 'skip');
  const FIX = (lang, port) => {
    const tasks = [{ id: 'v', kind: 'http', name: 'clip.webm', source: { url: 'https://x/v' }, dir: '/sdcard/Download', state: 'done', done: 1, total: 1, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: 'clip.webm', size: 1, done: 1, priority: 1 }], addedAt: Date.now() - 60e3, doneAt: Date.now(), engine: 'native' }];
    const api = { addListener: async () => ({ remove() {} }), list: async () => ({ tasks }), defaultDir: async () => ({ dir: '/sdcard/Download' }), localUrl: async () => ({ url: `http://127.0.0.1:${port}/media/clip.webm` }), siblings: async () => ({ paths: [] }), orientation: async () => ({}), pip: async () => ({ ok: true }), pipAuto: async () => ({}) };
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }) }, PluginHeaders: [] };
    localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], navOrder: ['downloads'], playerWith: 'app' })); localStorage.setItem('kt.player', JSON.stringify({ controlsTimeout: 60 }));
  };
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  try {
    for (const [W, H] of [[360, 800], [412, 915], [915, 412]]) for (const lang of ['en', 'ar']) {
      const tag = `${W}x${H} ${lang}`; const up = H > W;
      const ctx = await b.newContext({ ...devices['Pixel 7'], viewport: { width: W, height: H }, screen: { width: W, height: H }, deviceScaleFactor: 2 });
      const p = await ctx.newPage(); await p.addInitScript(`(${FIX.toString()})(${JSON.stringify(lang)}, ${port})`);
      await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForSelector('.task-card', { timeout: 10000 });
      await p.click('.task-card[data-id="v"] .task-actions button >> nth=0'); await p.waitForSelector('.kt-player .kt-row.buttons [data-fixed="grid"]', { timeout: 10000 });
      await p.evaluate(() => { const v = document.querySelector('.kt-video'); v.pause(); document.querySelector('.kt-player').classList.remove('hide-ui'); }); await p.waitForTimeout(700);
      const ROW = () => { const row = document.querySelector('.kt-player .kt-row.buttons'); const rr = row.getBoundingClientRect(); const bs = [...row.querySelectorAll('button')].filter((x) => x.getClientRects().length);
        const box = (x) => { const r = x.getBoundingClientRect(); return { id: x.dataset.tool || x.dataset.fixed, l: r.left, r: r.right, w: r.width, h: r.height, shown: r.left >= rr.left - 0.5 && r.right <= rr.right + 0.5 }; };
        return { dir: getComputedStyle(row).direction, x: row.scrollLeft, max: row.scrollWidth - row.clientWidth, cls: row.className, page: [scrollX, document.scrollingElement.scrollLeft, document.body.scrollLeft], rr: { l: rr.left, r: rr.right, t: rr.top, h: rr.height }, bs: bs.map(box) }; };
      const a = await p.evaluate(ROW); const ids = a.bs.map((x) => x.id);
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, `row-${W}x${H}-${lang}-rest.png`) }); }
      ok(`[${tag}] every default bar tool in the row (none left for the tools grid)`, BAR.every((id) => ids.includes(id)), ids);
      ok(`[${tag}] every button of the row at least 48 x 48 px`, a.bs.every((x) => x.w >= 47.5 && x.h >= 47.5), a.bs.filter((x) => x.w < 47.5 || x.h < 47.5));
      ok(`[${tag}] the row left to right (lock first, the grid last)`, a.dir === 'ltr' && ids[0] === 'lock' && ids[ids.length - 1] === 'grid' && a.bs.every((x, i) => !i || x.l >= a.bs[i - 1].r - 0.5), ids);
      if (!up) { ok(`[${tag}] sideways: the row fits, nothing to scroll`, a.max <= 1 && a.bs.every((x) => x.shown), a); await ctx.close(); continue; }
      ok(`[${tag}] upright: the row starts at its left end, scrolls sideways, a fade at the end with more`, a.x === 0 && a.max > 1 && a.bs[0].shown && /more-r/.test(a.cls) && !/more-l/.test(a.cls), a);
      // (A finger's swipe from right to left on the row, the browser's own touch input.)
      const cdp = await ctx.newCDPSession(p); const y = a.rr.t + a.rr.h / 2; let t0 = Date.now() / 1000; const pt = (x) => [{ x, y, id: 0, radiusX: 4, radiusY: 4, force: 0.5 }];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(W - 40), timestamp: t0 });
      for (let i = 1; i <= 16; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(W - 40 - i * 15), timestamp: (t0 += 0.016) }); await p.waitForTimeout(16); }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: (t0 += 0.01) }); await p.waitForTimeout(900);
      const s = await p.evaluate(ROW);
      ok(`[${tag}] a finger's swipe scrolls the row, not the page; no tool sheet opened by it`, s.x > 20 && s.page.every((v) => v === 0) && !(await p.$('.sheet')), { x: s.x, page: s.page });
      await p.evaluate(() => { const row = document.querySelector('.kt-player .kt-row.buttons'); row.scrollLeft = row.scrollWidth; }); await p.waitForTimeout(300);
      const e = await p.evaluate(ROW);
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `row-${W}x${H}-${lang}-end.png`) });
      ok(`[${tag}] scrolled to the end: the floating window, Fit, the camera and the grid wholly shown; the fade now at the start`, ['pip', 'aspect', 'shot', 'grid'].every((id) => e.bs.find((x) => x.id === id)?.shown) && /more-l/.test(e.cls) && !/more-r/.test(e.cls), e);
      await ctx.close();
    }
  } finally { await b.close(); web.close(); }
}
phoneRow().catch((e) => ok('the phone row in the page', false, String(e && e.stack || e))).then(() => { console.log(fails ? `${fails} failed` : 'all ok'); process.exit(fails ? 1 : 0); });
