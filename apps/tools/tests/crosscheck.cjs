// node tests/crosscheck.cjs: faults put right on one platform or in one section, checked where else they were — a bare
// «%» in a name (safeDecode), aria2's lost connections in the system's own language, an answer that never came kept as
// «nothing there». In node.
const esbuild = require('esbuild'); const path = require('node:path'); const src = path.join(__dirname, '..', 'src');
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log(c ? 'ok  ' : 'FAIL', n, c || x === undefined ? '' : JSON.stringify(x)); };
/** A module of the app, the ones it asks for in `stubs` replaced. */
const load = async (file, stubs = {}) => {
  const plugin = { name: 'stubs', setup(b) { b.onResolve({ filter: /.*/ }, (a) => a.path in stubs ? { path: a.path, namespace: 'stub' } : null); b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: stubs[a.path], loader: 'js' })); } };
  const out = await esbuild.build({ entryPoints: [path.join(src, file)], bundle: true, write: false, format: 'cjs', platform: 'node', define: { __APP_VERSION__: '"0.0.0"' }, logLevel: 'silent', loader: { '.woff2': 'empty', '.ttf': 'empty', '.otf': 'empty' }, plugins: [plugin] });
  const m = {}; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports = {}, require); return m.exports;
};
const tried = (f) => { try { return f(); } catch (e) { return String(e); } };
const store = new Map(); globalThis.localStorage ??= { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k), length: 0, key: () => null };

(async () => {
  { const S = await load('player/sidecarSubs.ts'), C = await load('remote/commands.ts'), N = await load('views/filesNames.ts'); const u = 'https://media.example/films/100%.mkv';
    let r = tried(() => S.networkSidecars(u, '100%.mkv', false)); ok('a direct link with a bare «%»: its subtitles are looked for', Array.isArray(r) && r.length === 4 && r[0].name === '100%.srt', r);
    r = tried(() => C.cleanOpen({ url: u })); ok('a video sent to the computer by a link with a bare «%»: opened, named', r?.name === '100%.mkv', r);
    r = tried(() => N.readShared({ items: [{ uri: 'content://x/50%25%20off%.zip' }] })); ok('a file shared into Files, its link with a bare «%»', r?.[0]?.name === '50% off%.zip', r); }

  { // (What aria2 says on a computer whose Windows speaks Arabic.)
    const E = await load('downloads/errors.ts'); const f = (s) => E.failureOf(s); const no = f('Failed to establish connection, cause: لا يمكن الوصول إلى الشبكة');
    ok('aria2: no connection, the cause in the system\'s language — tried again once back online', no?.step === 'retry' && no.net === true, no);
    ok('aria2: cut in the middle — «Try again», said as a cut', ['Got EOF from the server.', 'Failed to receive data, cause: تم إغلاق الاتصال', 'Failed to send data, cause: x'].every((x) => f(x)?.step === 'retry' && f(x).text === f('Connection reset').text)); }

  { // (A computer: a file dragged from one Files pane to the other, a cover dragged by its picture — «Files» and «text» too.)
    const on = {}; const body = []; const later = () => new Promise((r) => setTimeout(r, 5)); const W = { addEventListener: (k, f) => { (on[k] ??= []).push(f); } }; const fire = (k, types = []) => { const e = { target: null, dataTransfer: { types, items: [], files: [], getData: () => '/home/a.mkv' }, preventDefault() {} }; for (const f of on[k] ?? []) f(e); };
    const D = await load('ui/dropzone.ts', { './dom': 'export const toast = (m) => globalThis.__toasts.push(m);', './dropAreas': 'export const dropVeil = () => { const b = globalThis.__body; const v = { at: () => "download", remove() { b.splice(b.indexOf(v), 1); } }; b.push(v); return v; }; export const dropOn = async () => {};', '../i18n': 'export const t = (k) => k; export const formatBytes = String;', '../router': 'export const navigate = () => {};', '../engine': 'export const getEngine = () => ({}); export const parseSources = () => [];', '../settings': 'export const getSettings = () => ({}); export const updateSettings = () => {};', '../native': 'export const clipboardText = async () => "";', '../views/add': 'export const addSheet = () => {};' });
    const keep = [globalThis.window, globalThis.document]; globalThis.window = W; globalThis.document = { querySelector: () => null }; globalThis.__body = body; globalThis.__toasts = [];
    D.startDropAndKeys(); fire('dragstart'); fire('dragenter', ['text/kt-paths', 'text/plain']); await later(); const inside = body.length; fire('drop', ['text/plain']); const said = globalThis.__toasts.length; fire('dragend');
    fire('dragenter', ['Files']); await later(); const outside = body.length; fire('drop', ['Files']); [globalThis.window, globalThis.document] = keep;
    ok('what is dragged inside the app opens no «drop here», what comes from outside does', inside === 0 && said === 0 && outside === 1 && body.length === 0, { inside, said, outside }); }

  { // (The phone's subtitle delay held, and its panel closed by Back meanwhile: no release ever reaches the button.)
    const mk = () => { const on = {}; return { isConnected: true, addEventListener: (k, f) => { (on[k] ??= []).push(f); }, removeEventListener: (k, f) => { on[k] = (on[k] ?? []).filter((x) => x !== f); }, fire: (k) => { for (const f of [...(on[k] ?? [])]) f({}); } }; };
    const keep = globalThis.window; const w = globalThis.window = Object.assign(mk(), { setTimeout, clearTimeout, setInterval, clearInterval }); const { holdRepeat } = await load('player/hold.ts'); const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    let n = 0; const b = mk(); holdRepeat(b, () => { n++; }); b.fire('pointerdown'); b.fire('pointerup'); b.fire('click'); const tap = n; b.fire('pointerdown'); await wait(700); const held = n; b.isConnected = false; await wait(150); const gone = n; await wait(400); const after = n;
    const c = mk(); let m = 0; holdRepeat(c, () => { m++; }); c.fire('pointerdown'); await wait(600); w.fire('pointerup'); await wait(80); const up = m; await wait(300); globalThis.window = keep;
    ok('a held stepper: a tap is one step, held it repeats, and it ends when its panel is closed or the finger is lifted anywhere', tap === 1 && held > 2 && after === gone && up > 1 && m === up, { tap, held, gone, after, up, m }); }

  { const { fontFileName: f } = await load('player/fontFileName.ts');
    ok('fonts written beside a clip, a frame, in mpv\'s folder: two Arabic names are two files, plain names as before', f('خط الرقعة') !== f('خط الكوفة') && f('خط.ttf') !== f('حر.ttf') && /^_-[0-9a-f]+\.ttf$/.test(f('خط.ttf')) && f('Noto Sans JP') === 'Noto_Sans_JP' && f('a b.otf') === 'a_b.otf', [f('خط الرقعة'), f('خط.ttf')]); }

  { // (A media server that is asleep the first time, busy the second, then answers.)
    let n = 0; globalThis.__req = async () => { n++; if (n === 1) throw new Error('timeout'); return n === 2 ? { status: 502, body: '' } : { status: 200, body: JSON.stringify({ ProviderIds: { Imdb: 'tt0903747' } }) }; };
    const M = await load('video/mediaServer.ts', { '../http': 'export const request = (...a) => globalThis.__req(...a);', '../settings': 'export const getSettings = () => ({}); export const updateSettings = () => {};' });
    const s = { id: 'a', url: 'http://srv', userId: 'u', token: 't', name: 'x', type: 'jellyfin' }; const got = []; for (let i = 0; i < 4; i++) got.push((await M.seriesImdb(s, 'show')) ?? '');
    ok('a show whose server did not answer: asked again, then kept', JSON.stringify(got) === '["","","tt0903747","tt0903747"]' && n === 3, { got, n }); }

  console.log(bad ? `crosscheck: ${bad} FAILED` : 'crosscheck: all passed'); process.exit(bad ? 1 : 0);
})();
