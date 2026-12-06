// node tests/listenshape.cjs: Tools 0.26.7 — a phone plugin's addListener may answer with a promise of the handle, with
// the handle itself, or throw; Capture's clip progress (Make a GIF / clips) and «Save selected» (the gallery and a
// picked folder through the phone's providers) complete in all three cases, with their progress heard where the
// plugin gives it. No browser, no device: the modules bundled with a made-up phone plugin. (KT_SRC: another source
// folder, to run the same checks on an older copy.)
const esbuild = require('esbuild'); const path = require('node:path');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); };
const src = process.env.KT_SRC || path.join(__dirname, '..', 'src');
const entry = `export { listen as clipListen } from ${JSON.stringify(path.join(src, 'capture/clipExport'))};\nexport { saveItemsTo } from ${JSON.stringify(path.join(src, 'capture/ops'))};\nexport { hear } from ${JSON.stringify(path.join(src, 'nativeHear'))};`;
const out = esbuild.buildSync({ stdin: { contents: entry, resolveDir: src, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.ttf': 'empty', '.otf': 'empty', '.woff': 'empty', '.woff2': 'empty', '.png': 'empty', '.jpg': 'empty', '.svg': 'empty', '.wasm': 'empty' } });

const store = new Map();
global.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
global.window = global; global.document = { createElement: () => ({ style: {}, append() {}, remove() {}, click() {} }), body: { append() {} } };
let plugin = {};
window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { get KurokawaTools() { return plugin; } } };
const m = {}; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports = {}, require); const K = m.exports;

/** A made-up phone plugin whose addListener answers in the given shape; events are sent through `emit`. */
function stub(shape) {
  const subs = new Map(); let removed = 0;
  const handle = (ev, fn) => ({ remove() { removed++; subs.get(ev)?.delete(fn); } });
  const p = {
    ffmpeg: async () => ({ code: 0, log: '' }), clipsDir: async () => ({ dir: '/clips' }),
    addListener(ev, fn) {
      if (shape === 'throw') throw new Error('addListener exploded');
      if (!subs.has(ev)) subs.set(ev, new Set()); subs.get(ev).add(fn);
      return shape === 'promise' ? Promise.resolve(handle(ev, fn)) : handle(ev, fn);
    },
    emit(ev, d) { for (const fn of subs.get(ev) ?? []) fn(d); },
    async mediaSave(o) { this.emit('files', { id: o.id, status: 'progress', files: 1, ofFiles: o.paths.length }); this.emit('files', { id: o.id, status: 'progress', files: o.paths.length, ofFiles: o.paths.length }); return { saved: o.paths.slice(), failed: [], name: 'Pictures/Kurokawa' }; },
    async treeSave(o) { this.emit('files', { id: o.id, status: 'progress', files: o.paths.length, ofFiles: o.paths.length }); return { saved: o.paths.slice(), failed: [], name: 'Shots' }; },
    async treeOk() { return { ok: true }; },
    get removed() { return removed; },
  };
  return p;
}

(async () => {
  for (const shape of ['handle', 'promise', 'throw']) {
    plugin = stub(shape);
    // The clip run's progress (Make a GIF / clips on the phone).
    const seen = []; let off = null, err = null;
    try { off = await K.clipListen((p) => seen.push(p.time)); } catch (e) { err = String(e && e.message || e); }
    ok(`${shape}: the clip's progress listener is set without failing`, !err && typeof off === 'function', err);
    plugin.emit('ffmpegProgress', { id: 'r', time: 2.5 });
    if (shape !== 'throw') ok(`${shape}: the clip's progress is heard`, seen.length === 1 && seen[0] === 2.5, seen);
    try { off && off(); } catch (e) { err = String(e); } ok(`${shape}: the listener is removed without failing`, !err, err);
    if (shape !== 'throw') ok(`${shape}: …through the handle's remove()`, plugin.removed === 1, plugin.removed);
    plugin.emit('ffmpegProgress', { id: 'r', time: 9 }); ok(`${shape}: nothing heard after removal`, seen.length === (shape === 'throw' ? 0 : 1), seen);

    // «Save selected» to the gallery and to the folder picked before.
    const files = Array.from({ length: 13 }, (_, i) => `/work/still-${i + 1}.jpg`);
    for (const dest of ['gallery', { uri: 'content://tree/shots', name: 'Shots' }]) {
      const steps = []; let r = null; err = null;
      try { r = await K.saveItemsTo(files, { dest, onStep: (d, n) => steps.push(`${d}/${n}`) }); } catch (e) { err = String(e && e.message || e); }
      const what = dest === 'gallery' ? 'gallery' : 'a picked folder';
      ok(`${shape}: «Save selected» (13) to ${what} completes`, !err && r && r.saved === 13 && r.failed.length === 0, err || r);
      if (shape !== 'throw') ok(`${shape}: …its progress is reported`, steps.includes('13/13'), steps);
    }
  }
  plugin = {}; let h = null, err = null; try { h = await K.hear(null, 'x', () => undefined); h.remove(); } catch (e) { err = String(e); }
  ok('no plugin at all: a handle that does nothing', !err && h, err);
  console.log(`\nlistenshape: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();
