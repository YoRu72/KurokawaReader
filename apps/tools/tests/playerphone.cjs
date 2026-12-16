// node tests/playerphone.cjs
// The player's rules on a phone, without a browser (made-up tasks and names, nothing reached):
// - mpv's start (nextRules.ts mpvStart): the place asked for wins; a kept place only with «always» and under the web
//   view's rules — not in the first 5 s, not in the last 10 s, not past 90 % once watched.
// - a sleep timer carried to the next player only for the hand-over (carriedSleep), not into a video opened later.
// - a download's file whole on disk still finds what was kept while it was streamed (keysOf's altKey).
// - a batch's file played with its own episode (batchEpisode.ts): from meta.fileEps, else its name, none for an extra.
// - playTaskFile (views/player.ts) on a 12-file batch still coming asks the engine for the opened file's stream only;
//   the others stand as «stream:/<task>/<file>», each item's task carrying its own episode.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const run = (text) => { const mod = { exports: {} }; new Function('module', 'exports', 'require', text)(mod, mod.exports, require); return mod.exports; };
/** Modules replaced by the test's own (by the import's path as written). */
const stubs = (map) => ({ name: 'stubs', setup(b) {
  b.onResolve({ filter: /.*/ }, (a) => (a.path in map ? { path: a.path, namespace: 'stub' } : undefined));
  b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: map[a.path], loader: 'js' }));
} });
const load = async (f, map = {}) => run((await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', loader: { '.ttf': 'empty', '.woff2': 'empty', '.woff': 'empty', '.png': 'empty', '.svg': 'empty', '.wasm': 'empty' }, logLevel: 'silent', plugins: [stubs(map)] })).outputFiles[0].text);
const I18N = 'module.exports = { t: (k) => k, localDigits: (s) => String(s) };';

(async () => {
  // ---- mpv's start
  const N = await load('player/nextRules.ts'); const dur = 1400;
  ok('mpv start: the place asked for wins', N.mpvStart({ startAt: 42, mem: { pos: 600, duration: dur }, resume: 'always' }) === 42);
  ok('mpv start: a kept place in the middle', N.mpvStart({ mem: { pos: 600, duration: dur }, resume: 'always' }) === 600);
  ok('mpv start: a finished episode (1 s before its end) from the start', N.mpvStart({ mem: { pos: dur - 1, duration: dur }, resume: 'always' }) === 0);
  ok('mpv start: the first 5 s from the start', N.mpvStart({ mem: { pos: 3, duration: dur }, resume: 'always' }) === 0);
  ok('mpv start: past 90 % once watched from the start', N.mpvStart({ mem: { pos: 0.95 * dur, duration: dur, watched: true }, resume: 'always' }) === 0);
  ok('mpv start: «ask» and «never» not sought at the open', N.mpvStart({ mem: { pos: 600, duration: dur }, resume: 'ask' }) === 0 && N.mpvStart({ mem: { pos: 600, duration: dur }, resume: 'never' }) === 0);
  ok('mpv start: nothing kept', N.mpvStart({ resume: 'always' }) === 0);
  // ---- the sleep timer carried
  const now = 1_000_000_000; const c = { at: now + 60_000, mins: 30, ends: 0, made: now };
  ok('sleep carry: taken by the next player at once', N.carriedSleep(c, now + 2000) === c);
  ok('sleep carry: left behind hours later', N.carriedSleep(c, now + 2 * 3600_000) === null);
  ok('sleep carry: none', N.carriedSleep(null, now) === null);
  // ---- the kept place of a download watched while it came
  const S = await load('player/source.ts', { '../i18n': I18N });
  const task = { id: 'T', name: 'Show batch', kind: 'torrent', state: 'done', files: [] };
  const k1 = S.keysOf({ url: 'http://127.0.0.1:5555/T/3', name: 'a', task, fileIndex: 3 });
  ok('keys: a stream is kept under stream:/<task>/<file>, no other key', k1.key === 'stream:/T/3' && k1.altKey === undefined, k1);
  const k2 = S.keysOf({ url: 'file:///x/a.mkv', name: 'a', task, fileIndex: 3, localPath: '/x/a.mkv' });
  ok('keys: the finished file under its path, its stream\'s key read too', k2.key === '/x/a.mkv' && k2.altKey === 'stream:/T/3', k2);
  ok('keys: a file with no task has no other key', S.keysOf({ url: 'file:///x/b.mkv', name: 'b', localPath: '/x/b.mkv' }).altKey === undefined);
  // ---- a batch's file and its episode
  const BE = await load('player/batchEpisode.ts'); const A = await load('anime/anitomy.ts');
  const parse = (n) => () => A.parseFilename(n);
  const meta = { anilistId: 7, title: 'Show', batch: true, episode: 1, fileEps: { 3: [4], 5: [], 6: [7, 8] } };
  ok('batch episode: from fileEps', BE.batchFileEpisode(meta, 3, parse('[Grp] Show - 09 [1080p].mkv')) === 4);
  ok('batch episode: a file of two episodes counts as its last', BE.batchFileEpisode(meta, 6, parse('x.mkv')) === 8);
  ok('batch episode: an extra in fileEps has none (not the batch\'s own 1)', BE.batchFileEpisode(meta, 5, parse('[Grp] Show - 05.mkv')) === undefined);
  ok('batch episode: not in fileEps → the name\'s', BE.batchFileEpisode({ ...meta, fileEps: undefined }, 9, parse('[Grp] Show - 09 [1080p].mkv')) === 9);
  ok('batch episode: an opening by name has none', BE.batchFileEpisode({ ...meta, fileEps: undefined }, 9, parse('[Grp] Show - NCOP 01 [1080p].mkv')) === undefined);
  ok('batch episode: a single episode\'s download and a film untouched', BE.batchFileEpisode({ anilistId: 7, episode: 3 }, 0, parse('x - 05.mkv')) === null && BE.batchFileEpisode({ anilistId: 7 }, 0, parse('Film 2.mkv')) === null);
  const tk = { id: 'B', meta, files: [] }; const t3 = BE.taskForFile(tk, 3, parse('a'));
  ok('batch task: a copy with the file\'s episode, the same id, the batch kept', t3 !== tk && t3.meta.episode === 4 && t3.id === 'B' && t3.meta.batch === true && tk.meta.episode === 1);

  // ---- playTaskFile on a batch still coming
  globalThis.__rec = { stream: [], opened: null };
  const map = {
    '../ui/dom': 'module.exports = { h: () => ({}), icon: () => ({}), iconButton: () => ({}), toast: () => {}, openSheet: () => ({}) };',
    '../i18n': I18N, '../ui/backstack': 'module.exports = { pushLayer: () => () => {} };',
    '../native': 'module.exports = { openExternal: async () => {}, ktPlugin: () => null, nativePlatform: () => "web", openFolder: async () => false };',
    '../settings': 'module.exports = { getSettings: () => ({ addons: ["player"], playerWith: "app" }), updateSettings: () => {} };',
    '../engine': 'module.exports = { isVideo: (p) => /\\.mkv$/.test(p), getEngine: () => ({ streamUrl: async (id, i) => { globalThis.__rec.stream.push(i); return "http://127.0.0.1:9/" + id + "/" + i; } }) };',
    '../player/returnTo': 'module.exports = { forgetPlayerOpen: () => {}, notePlayerOpen: () => {} };',
    '../player/files': 'module.exports = { localFileUrl: async (p) => "file://" + p };',
    '../engine/localPath': 'module.exports = { localPathOf: (x, i) => "/dl/" + x.files.find((f) => f.index === i).path };',
    '../player/player': 'module.exports = { openPlayer: (s) => { globalThis.__rec.opened = s; } };',
  };
  const V = await load('views/player.ts', map);
  const files = Array.from({ length: 12 }, (_, i) => ({ index: i, path: `Show/[Grp] Show - ${String(i + 1).padStart(2, '0')} [1080p].mkv`, size: 100, done: i < 2 ? 100 : 10, priority: 4 }));
  const batch = { id: 'B12', name: 'Show batch', kind: 'torrent', state: 'downloading', files, meta: { anilistId: 7, title: 'Show', batch: true, fileEps: Object.fromEntries(files.map((f) => [String(f.index), [f.index + 1]])) } };
  const start = { status() {}, fail(e) { globalThis.__rec.fail = e; }, handover() {}, cancelled: false };
  await V.playTaskFile(batch, 4, { start });
  const o = globalThis.__rec.opened;
  ok('playTaskFile: one stream asked for, the opened file\'s', JSON.stringify(globalThis.__rec.stream) === '[4]', globalThis.__rec);
  ok('playTaskFile: the player opened on it, with its episode (5)', !!o && o.url === 'http://127.0.0.1:9/B12/4' && o.task.meta.episode === 5 && o.task.id === 'B12', o && { url: o.url, ep: o.task?.meta?.episode });
  const pl = o?.playlist ?? [];
  ok('playTaskFile: the playlist has all 12; finished files by their path, those coming stand as stream:/<task>/<file>', pl.length === 12 && pl[0].url === 'file:///dl/Show/[Grp] Show - 01 [1080p].mkv' && pl[7].url === 'stream:/B12/7' && pl[4].url === o.url, pl.map((p) => p.url));
  ok('playTaskFile: each item\'s task with its own episode', pl[7]?.task.meta.episode === 8 && pl[0]?.task.meta.episode === 1);
  console.log(fails ? `${fails} FAILED` : 'all ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
