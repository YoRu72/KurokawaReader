// A video keeps its place, watched mark, bookmarks, pins and playlist entries after it is moved or renamed (in node:
// src/player/contentKey.ts, followFile.ts, src/views/vlibMem.ts, on a storage and a memory made here):
//   · found again by its exact size and a length within two seconds: renamed, moved, moved to a computer's other folder;
//   · a copy left alone; the memory card out or no permission: copied, the old record kept, given once; two as close: nothing;
//   · records of before sizes were kept, filled in from the library; a video marked New or None by hand stays so;
//   · cheap with 5,000 videos: only those with a record of their very size are looked at;
//   · played before the library was read: found first, its queue after it; Incognito and other apps' videos not;
//   · a move job of Files: done, with files skipped, stopped half way in a folder, failed; many renamed at once, names swapped.
const path = require('node:path'); const esb = require('esbuild'); const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 500)); if (!c) fails++; };
class Mem { constructor() { this.m = new Map(); } get length() { return this.m.size; } key(i) { return [...this.m.keys()][i] ?? null; } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }
globalThis.localStorage = new Mem(); globalThis.sessionStorage = new Mem();
const S = '/storage/emulated/0', CARD = '/storage/1A2B-3C4D';
// ---- the storage: the files that are there, the storages mounted, and how often each thing was asked
const disk = { files: new Map(), roots: [], stats: 0, lengths: 0 };
const fx = {
  filesStat: async ({ path: p }) => { disk.stats++; const f = disk.files.get(p); return f ? { exists: true, dir: false, size: f.size } : { exists: false }; },
  filesRoots: async () => ({ roots: disk.roots }),
  videoProbe: async ({ path: p }) => { disk.lengths++; const f = disk.files.get(p); if (!f || !f.seconds) throw new Error('unreadable'); return { container: 'matroska', duration: f.seconds, bitrate: 0, streams: [{ type: 'video', codec: 'h264' }] }; },
};
globalThis.window = globalThis; globalThis.Capacitor = { getPlatform: () => 'android', isNativePlatform: () => true, isPluginAvailable: () => true, Plugins: { KurokawaTools: fx, Kurokawa: fx } };
globalThis.document = { documentElement: { classList: { contains: () => false } }, addEventListener() {}, querySelector: () => null, createElement: () => ({ style: {}, classList: { add() {} }, setAttribute() {}, append() {} }) };
globalThis.addEventListener ??= () => undefined; globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });

// (The Videos page's reader of a file, without the page: the phone's own, asked straight.)
const page = { name: 'page', setup(b) { b.onResolve({ filter: /views\/videosLocal$/ }, () => ({ path: 'videosLocal', namespace: 'page' })); b.onLoad({ filter: /.*/, namespace: 'page' }, () => ({ contents: 'export const probe = (path) => globalThis.Capacitor.Plugins.KurokawaTools.videoProbe({ path });' })); } };
(async () => {
  const out = await esb.build({ stdin: { contents: "export * as C from './player/contentKey'; export * as F from './player/followFile'; export * as M from './views/vlibMem'; export * as P from './player/prefs'; export * as L from './views/vlib'; export * as S from './settings'; export * as PR from './library/profiles'; export * as Q from './views/filesQueue'; export { runVerified } from './views/filesVerify';", resolveDir: SRC, loader: 'ts' }, plugins: [page], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.css': 'empty', '.svg': 'text', '.wasm': 'empty' }, define: { 'import.meta.url': '"file:///x"' } });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); const { C, F, M, P, L, S: Set_, PR, Q, runVerified } = mod.exports; PR.migrate?.({});
  const rec = (o = {}) => ({ pos: 600, duration: 1440.04, at: 5, watched: true, marks: [{ t: 60, label: '1:00' }], ...o });
  const reset = (mem, files, roots = [{ path: S, readable: true }]) => { localStorage.m.clear(); PR.migrate?.({}); M.writeMem(mem); disk.files = new Map(Object.entries(files)); disk.roots = roots; disk.stats = 0; disk.lengths = 0; P.sizes.clear(); };
  const lib = () => [...disk.files].map(([p, f]) => ({ path: p, size: f.size, duration: f.ms === undefined ? Math.round((f.seconds ?? 0) * 1000) : f.ms }));
  const A = `${S}/Movies/Show 01.mkv`; const f = (size = 7e8, seconds = 1440.9, o = {}) => ({ size, seconds, ...o }); const keys = () => Object.keys(M.readMem()).sort().join();

  // ---- renamed and moved outside the app, seen when the library is read
  reset({ [A]: rec({ size: 7e8 }) }, { [`${S}/Movies/Episode 1.mkv`]: f() });
  localStorage.setItem('kt.videos.pins', JSON.stringify({ '*': [A] })); localStorage.setItem('kt.playlists', JSON.stringify([{ id: 'a', name: 'L', kind: 'user', items: [{ path: A, name: 'x', added: 1 }], created: 1, updated: 1, last: A }]));
  let got = await F.afterLibrary(lib()); let r = M.readMem()[`${S}/Movies/Episode 1.mkv`];
  ok('renamed elsewhere: place, watched mark and bookmarks come over, the old record goes', r?.pos === 600 && r.watched && r.marks.length === 1 && r.at === 5 && !M.readMem()[A] && got.join() === `${S}/Movies/Episode 1.mkv`, M.readMem());
  ok('… and its pin and playlist entry', JSON.parse(localStorage.getItem('kt.videos.pins'))['*'][0].endsWith('Episode 1.mkv') && JSON.parse(localStorage.getItem('kt.playlists'))[0].items[0].path.endsWith('Episode 1.mkv') && JSON.parse(localStorage.getItem('kt.playlists'))[0].last.endsWith('Episode 1.mkv'));
  reset({ [A]: rec({ size: 7e8 }) }, { [`${CARD}/Films/Show 01.mkv`]: f() }, [{ path: S, readable: true }, { path: CARD, readable: true }]);
  await F.afterLibrary(lib()); ok('moved to the memory card', keys() === `${CARD}/Films/Show 01.mkv`, keys());
  reset({ [A]: rec({ size: 7e8 }) }, { [`${S}/x/other.mkv`]: f(7e8, 1443), [`${S}/x/size.mkv`]: f(7e8 + 1) });
  await F.afterLibrary(lib()); ok('three seconds longer, or one byte more: another video', keys() === A, keys());

  // ---- a copy, a card out, no permission
  reset({ [A]: rec({ size: 7e8 }) }, { [A]: f(), [`${S}/Backup/Show 01.mkv`]: f(7e8, 0) });
  await F.afterLibrary(lib()); ok('a copy: both left alone, its length not even read', keys() === A && disk.lengths === 0, [keys(), disk.lengths]);
  const onCard = `${CARD}/Show 01.mkv`, here = `${S}/Movies/Show 01.mkv`;
  reset({ [onCard]: rec({ size: 7e8 }) }, { [here]: f() });
  await F.afterLibrary(lib()); ok('the card out: the record copied, the old one kept', keys() === [here, onCard].sort().join() && M.readMem()[here].pos === 600 && !M.readMem()[here].given, M.readMem());
  { const m = M.readMem(); delete m[here]; M.writeMem(m); } await F.afterLibrary(lib()); ok('… given once: taken out of the history, it does not come back', keys() === onCard, keys());
  reset({ [A]: rec({ size: 7e8 }) }, { [`${S}/Movies/New.mkv`]: f() }, [{ path: S, readable: false }]);
  await F.afterLibrary(lib()); ok('no permission to look: copied, never deleted', keys() === [A, `${S}/Movies/New.mkv`].sort().join(), keys());
  reset({ [A]: rec({ size: 7e8 }) }, {}); await F.afterLibrary([{ path: `${S}/Movies/Ghost.mkv`, size: 7e8, duration: 1440040 }]);
  ok('a file the media index still lists but is not there takes nothing', keys() === A, keys());

  // ---- more than one
  const B = `${S}/Movies/B.mkv`; const to = `${S}/New/z.mkv`;
  reset({ [A]: rec({ size: 7e8, duration: 1440, pos: 1 }), [B]: rec({ size: 7e8, duration: 1441.5, pos: 2 }) }, { [to]: f(7e8, 1441.2) });
  await F.afterLibrary(lib()); ok('two of one size: the closest length', M.readMem()[to]?.pos === 2 && !!M.readMem()[A] && !M.readMem()[B], M.readMem());
  reset({ [A]: rec({ size: 7e8, duration: 1440.04 }), [B]: rec({ size: 7e8, duration: 1440.05 }) }, { [to]: f() });
  await F.afterLibrary(lib()); ok('two as close: nothing done', keys() === [A, B].sort().join(), keys());
  reset({ [A]: rec({ size: 7e8 }) }, { [`${S}/1.mkv`]: f(), [`${S}/2.mkv`]: f() });
  await F.afterLibrary(lib()); ok('one record, two new files of it: it goes to one only', Object.keys(M.readMem()).length === 1 && !M.readMem()[A], keys());

  // ---- lengths nobody can read; marks set by hand; records of before
  reset({ [A]: rec({ size: 7e8 }), [B]: rec({ size: 8e8 }) }, { [`${S}/D/Show 01.mkv`]: f(7e8, 0), [`${S}/D/renamed.mkv`]: f(8e8, 0) });
  await F.afterLibrary(lib()); ok('no length to be read: the same name and size move, a new name does not', keys() === [`${S}/D/Show 01.mkv`, B].sort().join(), keys());
  reset({ [A]: rec({ size: 7e8 }) }, { [`${S}/D/n.mkv`]: f(7e8, 1440.9, { ms: 0 }) });
  await F.afterLibrary(lib()); ok('a length the library lacks is read from the file', keys() === `${S}/D/n.mkv` && disk.lengths === 1, [keys(), disk.lengths]);
  reset({ [A]: rec({ size: 7e8 }) }, { [`${S}/D/n.mkv`]: f() }); L.setMark(`${S}/D/n.mkv`, 'new'); await F.afterLibrary(lib()); ok('marked New by hand: stays New', keys() === A, keys());
  reset({ [A]: rec() }, { [A]: f() }); await F.afterLibrary(lib()); ok('a record of before gets its size, its time untouched', M.readMem()[A].size === 7e8 && M.readMem()[A].at === 5, M.readMem());
  disk.files = new Map([[to, f()]]); await F.afterLibrary(lib()); ok('… and is found again after the next move', keys() === to, keys());
  reset({ [A]: rec() }, { [to]: f() }); await F.afterLibrary(lib()); ok('a record without a size, moved before the library was read: left as it is', keys() === A, keys());
  reset({ 'stream:/t1/0': rec({ size: 7e8 }), 'online:1:1:1': rec({ size: 7e8 }), 'https://x/a.mkv': rec({ size: 7e8 }) }, { [to]: f() }); await F.afterLibrary(lib());
  ok('streams, online episodes and addresses are never taken for the file', !M.readMem()[to] && Object.keys(M.readMem()).length === 3, keys());

  // ---- 5,000 videos
  { const mem = {}, files = {}; for (let i = 0; i < 1000; i++) mem[`${S}/V/${i}.mkv`] = rec({ size: 1e8 + i }); for (let i = 0; i < 5000; i++) files[`${S}/${i < 990 ? 'V' : 'W'}/${i}.mkv`] = f(1e8 + i);
    reset(mem, files); const t0 = Date.now(); await F.afterLibrary(lib()); const m = M.readMem();
    ok(`5,000 videos, 1,000 records, ten moved: only those ten looked at (${disk.stats} looks, no file read, ${Date.now() - t0} ms)`, disk.stats === 20 && disk.lengths === 0 && !!m[`${S}/W/995.mkv`] && !m[`${S}/V/995.mkv`] && Object.keys(m).length === 1000, disk); }

  // ---- played before the library was read
  const src = (p, o = {}) => ({ url: `http://127.0.0.1:1/${encodeURIComponent(p)}`, name: 'x', localPath: p, ...o }); const settle = () => new Promise((x) => setTimeout(x, 30));
  reset({ [A]: rec({ size: 7e8 }), [B]: rec({ size: 8e8, pos: 9 }) }, { [to]: f(), [`${S}/New/b.mkv`]: f(8e8) });
  await F.beforePlay(src(to, { playlist: [src(to), src(`${S}/New/b.mkv`)] })); ok('played from its new place: the old place is known when it opens', M.readMem()[to]?.pos === 600 && !M.readMem()[A], M.readMem());
  await settle(); ok('… and the rest of its queue follows', M.readMem()[`${S}/New/b.mkv`]?.pos === 9, M.readMem());
  P.remember(to, { pos: 700, duration: 1440 }); ok('the size is kept with the record when it plays', M.readMem()[to].size === 7e8 && M.readMem()[to].pos === 700 && M.readMem()[to].marks.length === 1, M.readMem()[to]);
  P.remember('stream:/t/0', { pos: 1 }); ok('… never with a stream\'s', !('size' in M.readMem()['stream:/t/0']));
  reset({ [A]: rec({ size: 7e8 }), 'stream:/t9/0': rec({ pos: 33 }) }, { [to]: f() }); await F.beforePlay(src(to, { task: { id: 't9', files: [] }, fileIndex: 0 })); ok('a download watched while it came: its own record stands', keys() === [A, 'stream:/t9/0'].sort().join(), keys());
  reset({ [A]: rec({ size: 7e8 }) }, { [to]: f() }); Set_.getSettings().incognito = true; await F.beforePlay(src(to)); await F.afterLibrary(lib()); ok('Incognito: nothing looked up or written', keys() === A && disk.stats === 0, [keys(), disk.stats]); Set_.getSettings().incognito = false;
  reset({ [A]: rec({ size: 7e8 }) }, { [to]: f() }); L.setLibPrefs({ historyExternal: false }); await F.beforePlay(src(to, { forCaller: true })); ok('handed in by another app, nothing kept of those: left alone', keys() === A, keys());

  // ---- a move job of Files
  const D = `${CARD}/In`, two = [{ path: S, readable: true }, { path: CARD, readable: true }]; const x1 = `${S}/Show/S1/1.mkv`, x2 = `${S}/Show/S1/2.mkv`, x3 = `${S}/Show/S2/3.mkv`;
  const show = { [x1]: rec({ pos: 1 }), [x2]: rec({ pos: 2, size: 5 }), [x3]: rec({ pos: 3 }), [`${S}/Showy/4.mkv`]: rec({ pos: 4 }) };
  reset(show, {}, two); await F.moveEnded({ status: 'done', placed: { [`${S}/Show`]: `${D}/Show` }, remaining: [] }, [`${S}/Show`], D);
  ok('a folder moved: all in it follow, a neighbour does not; the disk not asked', keys() === [`${D}/Show/S1/1.mkv`, `${D}/Show/S1/2.mkv`, `${D}/Show/S2/3.mkv`, `${S}/Showy/4.mkv`].sort().join() && disk.stats === 0, keys());
  reset({ [A]: rec(), [B]: rec({ pos: 2 }) }, { [B]: f() }, two); await F.moveEnded({ status: 'done', placed: { [A]: `${D}/Show 01 (2).mkv` }, remaining: [B] }, [A, B], D);
  ok('«keep both» under its new name, a skipped file under its old path', keys() === [`${D}/Show 01 (2).mkv`, B].sort().join(), keys());
  reset(show, { [`${D}/Show/S1/1.mkv`]: f(), [`${D}/Show/S1/2.mkv`]: f(6), [x3]: f() }, two); await F.moveEnded({ status: 'cancelled', placed: {}, remaining: [`${S}/Show`] }, [`${S}/Show`], D);
  ok('stopped half way in a folder: what arrived follows; what stayed, and a file of another size, do not', keys() === [`${D}/Show/S1/1.mkv`, x2, x3, `${S}/Showy/4.mkv`].sort().join(), keys());
  reset({ [A]: rec() }, { [A]: f() }, two); await F.moveEnded({ status: 'failed' }, [A], D); ok('a job that failed moves nothing that is still there', keys() === A, keys());
  reset({ [A]: rec() }, {}, two); await F.moveEnded({ status: 'done', placed: { [A]: `${D}/Show 01.mkv` }, remaining: [] }, [], D); ok('a job met again by a page loaded anew: known from its end alone', keys() === `${D}/Show 01.mkv`, keys());
  // … as the queue hears it, the Files page open or not; a job of a network place, a copy, and an extraction's last move never
  const ls = new Set(); const host = { mode: () => 'together', events: () => ({ addListener: (_e, fn) => { ls.add(fn); return { remove: () => ls.delete(fn) }; } }) };
  const job = async (id, kind, end, o = {}) => { Q.enqueue({ id, kind, label: id, from: S, to: D, start: async () => true, cancel() {}, save: { op: kind, paths: [A], dest: D }, ...o }, host); await settle(); for (const fn of [...ls]) fn({ id, status: 'progress', done: 1, total: 2 }); for (const fn of [...ls]) fn({ id, ...end }); await settle(); return keys(); };
  const whole = { status: 'done', placed: { [A]: `${D}/Show 01.mkv` }, remaining: [] };
  reset({ [A]: rec() }, {}, two); ok('the queue: a copy and a job of a network place carry nothing', (await job('c', 'copy', whole)) === A && (await job('r', 'remote', whole)) === A, keys());
  Q.link('part', 'x'); ok('… nor an extraction\'s own move into place', (await job('x', 'extract', { id: 'part', ...whole })) === A && Q.count() === 0, keys());
  ok('… a move does, heard by the queue alone', (await job('m', 'move', whole)) === `${D}/Show 01.mkv` && Q.count() === 0 && !ls.size, keys());
  { // a Full check's move: the copy checked in its stage, put in place under another name, the original let go
    const have = new Set([A]); const nm = (p) => p.split('/').pop(); const stage = `${D}/.stage`;
    const h = { start: async (id, op, paths, dest, _c, on) => { let e = {}; for (const p of paths) { if (op !== 'copy') have.delete(p); if (op === 'copy') have.add(`${dest}/${nm(p)}`); if (op === 'move') { have.add(`${dest}/Show 01 (2).mkv`); e = { placed: { [p]: `${dest}/Show 01 (2).mkv` }, remaining: [] }; } } setTimeout(() => on({ id, status: 'done', failed: [], ...e }), 1); },
      cancelSub() {}, ask() {}, list: async (d) => [...have].filter((p) => p.slice(0, p.lastIndexOf('/')) === d).map((p) => ({ name: nm(p), path: p, dir: false, size: 1 })), mkdir: async () => undefined, hash: async () => 'x', progress() {}, words: { copying: String, checking: String, placing: '', mismatch: String, kept: String } };
    const r = await runVerified(h, { id: 'v', op: 'move', paths: [A], dest: D, stage }).done; reset({ [A]: rec() }, {}, two); await F.moveEnded(r, [A], D);
    ok('a move with a Full check: followed to the name it was given', !have.has(A) && keys() === `${D}/Show 01 (2).mkv`, [r, keys()]); }
  reset({ [A]: rec({ pos: 1 }), [B]: rec({ pos: 2 }) }, {}); F.renamed(new Map([[A, B], [B, A], ['remote://1/a.mkv', 'remote://1/b.mkv']])); ok('renamed together, two names swapped: each keeps its own', M.readMem()[B].pos === 1 && M.readMem()[A].pos === 2, M.readMem());
  reset({ [A]: rec({ pos: 1 }), [B]: rec({ pos: 2 }) }, {}); M.memoryMoved(A, B); ok('moved over another file: the place is the moved one\'s', M.readMem()[B].pos === 1 && Object.keys(M.readMem()).length === 1, M.readMem());
  reset({ [A]: rec({ pos: 1 }), [B]: rec({ pos: 2 }) }, {}); M.memoryMoved(B, A); ok('… whichever of the two was kept first', M.readMem()[A].pos === 2 && Object.keys(M.readMem()).length === 1, M.readMem());
  reset({ 'C:\\V\\Show\\a.mkv': rec({ size: 7e8 }) }, { 'D:\\W\\a.mkv': f() }, [{ path: 'C:\\', readable: true }, { path: 'D:\\', readable: true }]); await F.afterLibrary(lib()); ok('a computer\'s other drive', keys() === 'D:\\W\\a.mkv', keys());
  reset({ 'E:\\V\\a.mkv': rec({ size: 7e8 }) }, { 'D:\\W\\a.mkv': f() }, [{ path: 'C:\\', readable: true }, { path: 'D:\\', readable: true }]); await F.afterLibrary(lib()); ok('… a drive that is unplugged: copied', keys() === 'D:\\W\\a.mkv,E:\\V\\a.mkv', keys());
  ok('what a storage\'s «not there» is worth', C.thereOf('/a/b', true, []) === true && C.thereOf('/a/b', false, [{ path: '/a' }]) === false && C.thereOf('/a/b', false, [{ path: '/c' }]) === null && C.thereOf('/a/b', undefined, [{ path: '/a' }]) === null);
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
