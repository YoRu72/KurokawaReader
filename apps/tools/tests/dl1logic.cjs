// DL1's pure rules in node, made-up names only: what of a download can be watched now (src/downloads/readyFiles.ts —
// finished wanted videos in episode order, the next not watched offered, a row's own action only for a finished video)
// and «Keep running in the background» (src/downloads/keepRunning.ts — the default by system, an older install's tray
// icon carried over, the close decision mirrored from desklogic.rs).
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 300)); if (!c) fails++; };
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
(async () => {
  const R = await load('downloads/readyFiles.ts');
  const F = (index, p, done, priority = 1, size = 100) => ({ index, path: p, size, done, priority });
  const x = { id: 't', kind: 'torrent', name: 'Invented Show', state: 'downloading', files: [F(0, 'Invented Show/Invented Show - 10.mkv', 100), F(1, 'Invented Show/Invented Show - 02.mkv', 100), F(2, 'Invented Show/Invented Show - 01.mkv', 100), F(3, 'Invented Show/Invented Show - 03.mkv', 40), F(4, 'Invented Show/Invented Show - 04.mkv', 100, 0), F(5, 'Invented Show/cover.jpg', 100), F(6, 'Invented Show/Invented Show - NCOP.mkv', 100)] };
  const list = R.readyVideos(x);
  ok('finished wanted videos only, episodes in order (10 after 2)', list.map((v) => v.index).join() === '2,1,0,6', list.map((v) => v.name));
  ok('an episode number read from the name; an extra (NCOP) has none', list[0].episode === 1 && list[2].episode === 10 && list[3].episode === undefined, list);
  const seen = (ids) => (v) => ids.includes(v.index);
  ok('none watched: the first', R.mainReady(list, seen([])).index === 2);
  ok('episode 1 watched: episode 2', R.mainReady(list, seen([2])).index === 1);
  ok('episodes 1 and 2 watched: episode 10', R.mainReady(list, seen([2, 1])).index === 0);
  ok('every one watched: the last finished', R.mainReady(list, seen([2, 1, 0, 6])).index === 6);
  ok('2 watched, 1 not: the next after the last watched (10)', R.mainReady(list, seen([1])).index === 0);
  ok('nothing finished: none', R.mainReady([], seen([])) === undefined);
  ok('a row plays: finished video yes; unfinished, skipped, not a video no', R.rowPlays(x, x.files[2]) && !R.rowPlays(x, x.files[3]) && !R.rowPlays(x, x.files[4]) && !R.rowPlays(x, x.files[5]));
  ok('a done task: its wanted videos are whole', R.rowPlays({ ...x, state: 'done' }, F(9, 'a.mp4', 0)) && !R.rowPlays({ ...x, state: 'done' }, F(9, 'a.mp4', 0, 0)));
  const K = await load('downloads/keepRunning.ts');
  ok('keep running: on for Windows by default, off elsewhere', K.keepRunningOf(undefined, 'windows') && K.keepRunningOf({}, 'win32') && !K.keepRunningOf({}, 'linux') && !K.keepRunningOf({}, 'macos'));
  ok('keep running: an older install with the tray icon on carries it over', K.keepRunningOf({ tray: true }, 'linux'));
  ok('keep running: a choice wins', !K.keepRunningOf({ keepRunning: false, tray: true }, 'windows') && K.keepRunningOf({ keepRunning: true }, 'linux'));
  ok('closing: hide with a tray; quit, or ask while downloading, without', K.closeAct(true, true, 2) === 'hide' && K.closeAct(true, false, 0) === 'quit' && K.closeAct(false, true, 1) === 'ask' && K.closeAct(false, true, 0) === 'quit');
  console.log(fails ? `${fails} FAILED` : 'all ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
