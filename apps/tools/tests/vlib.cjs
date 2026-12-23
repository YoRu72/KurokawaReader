// The video library's rules in node (src/views/vlib.ts, vlibMem.ts), on a made-up library and a storage made here:
//   · LIB-01 folders by their full path (two «Movies» stay two), the old bare-name address still found;
//   · LIB-16 the two sorts with their own directions, folders by count and length too; the old shared sort carried over;
//   · LIB-27 pins first whatever the sort, one set or one per view; LIB-28 hidden folders with their subfolders;
//   · LIB-24/25/26 the last played, what Play starts, NEW within its days, Mark as New / Last / Finished / None;
//   · LIB-20 the memory following a rename, a folder's move, a deletion;
//   · LIB-30 the tree: its root, a folder's subfolders and videos, flattened chains;
//   · LIB-18 a run of videos chosen by two holds, a tap's and a mouse's way; what is said of several added to a playlist;
//     «Play a link»: a page of a video site told from what the player opens;
//   · LIB-17 search: folder names too, inside one folder only;
//   · LIB-15 subtitle files beside a video (any case, «.en.srt»), codec names, the frame rate's label; LIB-31 covers;
//   · LIB-32 ffprobe's JSON read into one shape, and its text; LIB-35 Shorts: upright, short level ones, folders, blocked;
//   · LIB-29 the walk: .nomedia and dot-folders only when asked, Android/ skipped, known videos not repeated, limits;
//   · LIB-21 the player's memory: Incognito, videos from other apps, the cap chosen (none: all kept).
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 400)); if (c) passes++; else fails++; };
class Mem { constructor() { this.m = new Map(); } get length() { return this.m.size; } key(i) { return [...this.m.keys()][i] ?? null; } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
globalThis.localStorage = new Mem(); globalThis.sessionStorage = new Mem();
const DAY = 86_400_000; const NOW = Date.UTC(2026, 5, 1);
const V = (id, p, o = {}) => ({ id, path: p, name: p.split('/').pop(), folder: p.split('/').slice(-2)[0], duration: 60_000 * id, size: 1e6 * id, width: 1920, height: 1080, mtime: NOW - id * DAY, ...o });

(async () => {
  const L = await load('views/vlib.ts');
  const lib = [V(1, '/sdcard/Movies/Alpha.mkv'), V(2, '/sdcard/Movies/Beta.mkv'), V(3, '/sdcard/Download/Movies/Gamma.mp4', { dir: '/sdcard/Download/Movies' }), V(4, '/sdcard/Anime/Show/S01/Ep 01.mkv'), V(5, '/sdcard/Anime/Show/S01/Ep 02.mkv'), V(6, '/sdcard/Anime/Show/S02/Ep 01.mkv'), V(7, '/sdcard/DCIM/Camera/clip.mp4', { width: 1080, height: 1920, duration: 30_000 })];

  // ---- LIB-01
  const fs = L.groupFolders(lib); const movies = fs.filter((f) => f.name === 'Movies');
  ok('LIB-01: two folders named Movies stay two, each by its path', movies.length === 2 && movies.map((f) => f.key).sort().join() === '/sdcard/Download/Movies,/sdcard/Movies', movies.map((f) => f.key));
  ok('LIB-01: a folder\'s count, size and length', fs.find((f) => f.key === '/sdcard/Movies').count === 2 && fs.find((f) => f.key === '/sdcard/Movies').length === 180_000);
  ok('LIB-01: the plugin\'s own dir wins, else the path\'s', L.dirKey({ path: '/a/b/c.mkv', dir: '/x', folder: 'b' }) === '/x' && L.dirKey({ path: '/a/b/c.mkv', folder: 'b' }) === '/a/b');

  // ---- LIB-16
  const byName = L.sortVids(lib, 'name', true).map((v) => v.name); const byNameDesc = L.sortVids(lib, 'name', false).map((v) => v.name);
  ok('LIB-16: names A→Z and Z→A, numbers as numbers', byName[0] === 'Alpha.mkv' && byNameDesc[0] === 'Gamma.mp4' && L.sortVids([V(1, '/a/Ep 10.mkv'), V(2, '/a/Ep 9.mkv')], 'name', true)[0].name === 'Ep 9.mkv');
  ok('LIB-16: newest first, oldest first', L.sortVids(lib, 'date', false)[0].id === 1 && L.sortVids(lib, 'date', true)[0].id === 7);
  ok('LIB-16: folders by number of videos and by length', L.sortFolders(fs, 'count', false)[0].key === '/sdcard/Movies' && L.sortFolders(fs, 'length', false)[0].key === '/sdcard/Anime/Show/S01');
  localStorage.setItem('kt.videos.sort', 'name'); const carried = L.libPrefs();
  ok('LIB-16: the old shared sort carried to both kinds, A→Z', carried.videoSort === 'name' && carried.folderSort === 'name' && carried.videoAsc && carried.folderAsc);
  L.setLibPrefs({ videoSort: 'size', videoAsc: false }); ok('LIB-16: each kind keeps its own', L.libPrefs().videoSort === 'size' && L.libPrefs().folderSort === 'name');
  ok('defaults: fields merged with what is stored', L.libPrefs().fieldsV.subs === true && L.setLibPrefs({ fieldsV: { ...L.libPrefs().fieldsV, size: false } }).fieldsV.size === false && L.libPrefs().fieldsV.res === true);

  // ---- LIB-27 / LIB-28
  L.togglePin('/sdcard/DCIM/Camera', 'albums', false);
  ok('LIB-27: a pinned folder first whatever the sort', L.pinnedFirst(L.sortFolders(fs, 'name', true), (f) => f.key, L.pins('albums', false))[0].key === '/sdcard/DCIM/Camera');
  ok('LIB-27: pins shared between views unless kept apart', L.pins('tree', false).length === 1 && L.pins('tree', true).length === 0);
  ok('LIB-27: a second tap unpins', L.togglePin('/sdcard/DCIM/Camera', 'albums', false) === false && L.pins('albums', false).length === 0);
  ok('LIB-28: a hidden folder takes its subfolders with it, not its neighbours', L.visible(lib, ['/sdcard/Anime/Show']).length === 4 && L.visible(lib, ['/sdcard/Movie']).length === 7);

  // ---- LIB-24/25/26
  const mem = { '/sdcard/Movies/Alpha.mkv': { pos: 10, duration: 60, at: 5 }, '/sdcard/Movies/Beta.mkv': { pos: 60, duration: 60, watched: true, at: 9 } };
  const mv = L.sortVids(lib.filter((v) => L.dirKey(v) === '/sdcard/Movies'), 'name', true);
  ok('LIB-24: the last played of a folder', L.lastPlayed(mv, mem).name === 'Beta.mkv');
  ok('LIB-23: Play goes on after a finished one, else the first', L.playTarget(mv, mem) === 1 && L.playTarget([...mv, V(9, '/sdcard/Movies/Zeta.mkv')], mem) === 2 && L.playTarget(mv, {}) === 0);
  ok('LIB-25: NEW within its days and never played', L.isNew(V(2, '/x/a.mkv'), undefined, undefined, 7, NOW) && !L.isNew(V(9, '/x/b.mkv'), undefined, undefined, 7, NOW) && !L.isNew(V(1, '/x/c.mkv'), { pos: 3, duration: 9, at: 1 }, undefined, 7, NOW));
  let m2 = L.markAs(mem, { path: '/sdcard/Movies/Beta.mkv', duration: 60000 }, 'new', localStorage, NOW);
  ok('LIB-26: Mark as New — no memory, the label on even when old', !m2['/sdcard/Movies/Beta.mkv'] && L.isNew(V(99, '/sdcard/Movies/Beta.mkv'), undefined, L.marks()['/sdcard/Movies/Beta.mkv'], 7, NOW));
  m2 = L.markAs(m2, { path: '/sdcard/Movies/Beta.mkv', duration: 60000 }, 'finished', localStorage, NOW);
  ok('LIB-26: Finished — watched, the label gone', m2['/sdcard/Movies/Beta.mkv'].watched && !L.marks()['/sdcard/Movies/Beta.mkv']);
  m2 = L.markAs(m2, { path: '/sdcard/Movies/Alpha.mkv', duration: 60000 }, 'last', localStorage, NOW + 1);
  ok('LIB-26: Last played — its time now, its place kept', m2['/sdcard/Movies/Alpha.mkv'].at === NOW + 1 && m2['/sdcard/Movies/Alpha.mkv'].pos === 10);
  m2 = L.markAs(m2, { path: '/sdcard/Movies/Gamma.mp4', duration: 1 }, 'none', localStorage, NOW);
  ok('LIB-26: None — no memory, no NEW even when just added', !m2['/sdcard/Movies/Gamma.mp4'] && !L.isNew(V(0, '/sdcard/Movies/Gamma.mp4', { mtime: NOW }), undefined, L.marks()['/sdcard/Movies/Gamma.mp4'], 7, NOW));

  // ---- LIB-20
  const moved = L.memMoved({ '/a/x.mkv': { pos: 1, duration: 2, at: 3 }, '/a/sub/y.mkv': { pos: 4, duration: 5, at: 6 }, '/ab/z.mkv': { pos: 7, duration: 8, at: 9 } }, '/a', '/b');
  ok('LIB-20: a folder moved carries its videos\' memory, not a neighbour\'s', moved['/b/x.mkv'] && moved['/b/sub/y.mkv'] && moved['/ab/z.mkv'] && !moved['/a/x.mkv']);
  ok('LIB-20: deleted ones let go', Object.keys(L.memDropped(moved, ['/b/sub'])).join() === '/b/x.mkv,/ab/z.mkv');
  const P = await load('library/profiles.ts'); P.migrate({}); const M = await load('views/vlibMem.ts');
  localStorage.setItem(P.pk('kt.player.memory'), JSON.stringify({ '/sdcard/Movies/Old.mkv': { pos: 42, duration: 99, at: 1 } }));
  localStorage.setItem('kt.videos.marks', JSON.stringify({ '/sdcard/Movies/Old.mkv': 'new' })); localStorage.setItem('kt.videos.pins', JSON.stringify({ '*': ['/sdcard/Movies/Old.mkv', '/sdcard/Other.mkv'] }));
  M.memoryMoved('/sdcard/Movies/Old.mkv', '/sdcard/Movies/New.mkv'); ok('LIB-20: a rename keeps where it was left', M.readMem()['/sdcard/Movies/New.mkv']?.pos === 42 && !M.readMem()['/sdcard/Movies/Old.mkv']);
  ok('LIB-20: its mark and pin follow the rename', JSON.parse(localStorage.getItem('kt.videos.marks'))['/sdcard/Movies/New.mkv'] === 'new' && JSON.parse(localStorage.getItem('kt.videos.pins'))['*'].join() === '/sdcard/Movies/New.mkv,/sdcard/Other.mkv');
  M.memoryGone(['/sdcard/Movies/New.mkv']); ok('LIB-20: a deleted file forgotten', !Object.keys(M.readMem()).length);
  // (LIB-N6) a rename followed by the playlists that hold the file and by Shorts' loved and blocked lists
  localStorage.setItem('kt.playlists', JSON.stringify([{ id: 'a', name: 'L', kind: 'user', items: [{ path: '/sdcard/Movies/ep01.mkv', name: 'ep01.mkv', added: 1 }, { url: 'https://x/ep01.mkv', name: 'u', added: 1 }], created: 1, updated: 1, last: '/sdcard/Movies/ep01.mkv' }]));
  localStorage.setItem('kt.videos.shorts', JSON.stringify({ loved: ['/sdcard/Movies/ep01.mkv'], blocked: ['/sdcard/Movies/ep01.mkv', '/x.mp4'], seed: 3 }));
  M.memoryMoved('/sdcard/Movies/ep01.mkv', '/sdcard/Movies/Episode 01.mkv');
  const pl1 = JSON.parse(localStorage.getItem('kt.playlists'))[0]; const st1 = JSON.parse(localStorage.getItem('kt.videos.shorts'));
  ok('LIB-N6: a playlist\'s item and its «last» follow a rename, an address untouched', pl1.items[0].path === '/sdcard/Movies/Episode 01.mkv' && pl1.items[1].url === 'https://x/ep01.mkv' && pl1.last === '/sdcard/Movies/Episode 01.mkv', pl1);
  ok('LIB-N6: Shorts\' loved and blocked follow it', st1.loved[0] === '/sdcard/Movies/Episode 01.mkv' && st1.blocked.join() === '/sdcard/Movies/Episode 01.mkv,/x.mp4' && st1.seed === 3, st1);

  // ---- LIB-N1: a move's files, from what the job tells (never from «name: why» lines)
  const mvp = ['/s/a.mkv', '/s/b.mkv', '/s/c.mkv'];
  ok('LIB-N1: only the files the job placed, where it placed them', JSON.stringify(L.jobMoved(mvp, { placed: { '/s/a.mkv': '/d/a (1).mkv' }, remaining: ['/s/b.mkv', '/s/c.mkv'] }, '/d')) === JSON.stringify([['/s/a.mkv', '/d/a (1).mkv']]));
  ok('LIB-N1: nothing placed (all skipped or cancelled): nothing moved', L.jobMoved(mvp, { placed: {}, remaining: mvp }, '/d').length === 0);
  ok('LIB-N1: an engine without «placed»: what it did not leave behind, by its plain name', JSON.stringify(L.jobMoved(mvp, { remaining: ['/s/b.mkv'] }, 'D:\\Clips')) === JSON.stringify([['/s/a.mkv', 'D:\\Clips\\a.mkv'], ['/s/c.mkv', 'D:\\Clips\\c.mkv']]));

  // ---- LIB-30
  ok('LIB-30: the tree starts at the deepest common folder', L.treeRoot(lib) === '/sdcard' && L.treeRoot([V(1, '/a/b/c.mkv')]) === '/a/b');
  const top = L.treeAt(lib, '/sdcard', false);
  ok('LIB-30: a folder\'s subfolders and its own videos', top.dirs.map((d) => d.name).sort().join() === 'Anime,DCIM,Download,Movies' && top.vids.length === 0 && top.dirs.find((d) => d.name === 'Anime').count === 3);
  const flat = L.treeAt(lib, '/sdcard', true);
  ok('LIB-30: flattened, a chain of single folders is one step', flat.dirs.find((d) => d.path === '/sdcard/Anime/Show')?.name === 'Anime/Show' && flat.dirs.find((d) => d.path === '/sdcard/DCIM/Camera')?.name === 'DCIM/Camera');
  ok('LIB-30: a season\'s videos', L.treeAt(lib, '/sdcard/Anime/Show/S01', true).vids.length === 2);
  // (LIB-N3) a computer's back-slashed paths
  const W = (id, p) => ({ ...V(id, p), name: p.split('\\').pop(), folder: p.split('\\').slice(-2)[0], dir: p.slice(0, p.lastIndexOf('\\')) });
  const wl = [W(1, 'C:\\Videos\\Show\\S1\\e1.mkv'), W(2, 'C:\\Videos\\Show\\S2\\e1.mkv'), W(3, 'C:\\Videos\\Film\\f.mkv')];
  const wr = L.treeRoot(wl); const wt = L.treeAt(wl, wr, false);
  ok('LIB-N3: Windows: the tree\'s root and its folders', wr === 'C:\\Videos' && wt.dirs.map((d) => d.path).sort().join() === 'C:\\Videos\\Film,C:\\Videos\\Show' && wt.dirs.find((d) => d.name === 'Show').count === 2, { wr, d: wt.dirs.map((d) => [d.path, d.name]) });
  ok('LIB-N3: Windows: a hidden folder takes its subfolders, not a neighbour', L.visible(wl, ['C:\\Videos\\Show']).length === 1 && L.visible(wl, ['C:\\Videos\\Sho']).length === 3 && L.under('C:\\Videos\\Show\\S1', 'C:\\Videos'));
  const two = L.treeAt([W(1, 'C:\\A\\x.mkv'), W(2, 'D:\\B\\y.mkv')], L.treeRoot([W(1, 'C:\\A\\x.mkv'), W(2, 'D:\\B\\y.mkv')]), false);
  ok('LIB-N3: two drives: each a folder at the top', two.dirs.map((d) => d.path).sort().join() === 'C:,D:', two.dirs);
  ok('LIB-N3: a phone\'s paths as before (a «\\» in a name is a name\'s)', L.under('/a\\b', '/a') === false && L.treeRoot(lib) === '/sdcard');

  // ---- LIB-18: choosing several
  {
    const list = ['a', 'b', 'c', 'd', 'e', 'f']; const s = { sel: new Set(), anchor: '' }; const now = () => list.filter((x) => s.sel.has(x)).join('');
    ok('LIB-18: a run in the list\'s order, either way round, both ends with it', L.runOf(list, 'b', 'd').join('') === 'bcd' && L.runOf(list, 'd', 'b').join('') === 'bcd' && L.runOf(list, 'c', 'c').join('') === 'c');
    ok('LIB-18: a start that is not in the list as shown: the one held alone', L.runOf(['a', 'c'], 'b', 'c').join('') === 'c' && L.runOf(list, '', 'e').join('') === 'e');
    L.pick(s, list, 'b', 'run'); const one = now(); L.pick(s, list, 'd', 'run');
    ok('LIB-18: a hold starts, the next takes everything between', one === 'b' && now() === 'bcd', now());
    L.pick(s, list, 'c', 'one'); ok('LIB-18: a tap takes one off again', now() === 'bd', now());
    L.pick(s, list, 'f', 'one'); L.pick(s, list, 'e', 'run'); ok('LIB-18: the last one tapped is where the next run starts', now() === 'bdef', now());
    L.pick(s, ['a', 'f'], 'a', 'run'); ok('LIB-18: filtered: only what is shown is chosen', now() === 'abdef', now());
    s.sel.clear(); L.pick(s, list, 'c', 'run'); ok('LIB-18: a choice given up leaves no start behind', now() === 'c', now());
    L.pick(s, list, 'e', 'only'); const longer = now(); L.pick(s, list, 'a', 'only'); ok('LIB-18: Shift+click makes the run again from the same start', longer === 'cde' && now() === 'abc', [longer, now()]);
    L.pick(s, list, 'e', 'one'); L.pick(s, list, 'f', 'more'); ok('LIB-18: Ctrl+Shift+click adds its run', now() === 'abcef', now());
    const k = (o) => L.clickPick({ shiftKey: false, ctrlKey: false, metaKey: false, ...o });
    ok('LIB-18: a mouse\'s keys', k({}) === null && k({ ctrlKey: true }) === 'one' && k({ metaKey: true }) === 'one' && k({ shiftKey: true }) === 'only' && k({ shiftKey: true, ctrlKey: true }) === 'more');
    const Pl = await load('video/playlists.ts');
    ok('playlist: what is said — one alone, several new, some there, all there', [[1, 1], [0, 1], [5, 5], [3, 5], [0, 5]].map(([n, of]) => Pl.addedSay(n, of)).join() === 'plAdded,plAlready,plAddedN,plAddedSome,plAlreadyN');
    const V = await load('video/ytdlp.ts'); const kind = (u) => Pl.linkKind(u, V.isVideoHost);
    ok('link kind: a video site\'s page is for the downloader', ['https://www.youtube.com/watch?v=AAAAAAAAAAA', 'https://youtu.be/AAAAAAAAAAA', ' https://www.youtube.com/shorts/AAAAAAAAAAA ', 'https://vimeo.com/1'].every((u) => kind(u) === 'page'));
    ok('link kind: a file or a stream\'s list on such a site, other sites and cameras are for the player', ['https://archive.org/download/x/film.mp4', 'https://live.nhk.or.jp/a/master.m3u8', 'https://cdn.example/a.m3u8', 'rtsp://cam.local:554/stream1'].every((u) => kind(u) === 'play') && kind('youtube') === 'bad' && kind('') === 'bad');
  }

  // ---- LIB-17
  const fold = (s) => s.toLowerCase();
  const s1 = L.search(lib, 'movies', fold); ok('LIB-17: folder names matched too', s1.folders.length === 2 && s1.vids.length === 0);
  const s2 = L.search(lib, 'ep 01', fold, '/sdcard/Anime/Show/S02'); ok('LIB-17: inside one folder only, no folders listed', s2.vids.length === 1 && s2.vids[0].path.includes('S02') && s2.folders.length === 0);

  // ---- LIB-15 / LIB-31 / LIB-32
  const idx = L.subsIndex(['Ep 01.EN.srt', 'ep 01.ass', 'Ep 02.mkv', 'Ep 03.ja.vtt', 'notes.txt']);
  ok('LIB-15: subtitles beside, any case, the language part too', L.subsFor('Ep 01.mkv', idx).join() === 'ASS,SRT' && L.subsFor('Ep 03.mkv', idx).join() === 'VTT' && L.subsFor('Ep 02.mkv', idx).length === 0);
  ok('LIB-15: codec names and the frame rate', L.subName('hdmv_pgs_subtitle') === 'PGS' && L.subName('ass') === 'ASS' && L.subName('S_TEXT/UTF8') === 'UTF8' && L.fpsLabel(23.976) === '@23.976' && L.fpsLabel(25) === '@25' && L.fpsLabel(0) === '');
  ok('LIB-31: a cover by the video\'s name, then the folder\'s', L.coverFor('Film.mkv', ['cover.png', 'FILM.jpg']) === 'FILM.jpg' && L.coverFor('x.mkv', ['folder.webp', 'poster.jpg']) === 'poster.jpg' && L.coverFor('x.mkv', ['x.srt']) === null);
  const pr = L.fromFfprobe({ format: { format_name: 'matroska,webm', duration: '1440.5', bit_rate: '4000000' }, streams: [{ codec_type: 'video', codec_name: 'hevc', width: 1920, height: 1080, avg_frame_rate: '24000/1001', disposition: { default: 1 } }, { codec_type: 'audio', codec_name: 'opus', channels: 2, sample_rate: '48000', tags: { language: 'jpn' } }, { codec_type: 'subtitle', codec_name: 'ass', tags: { language: 'eng', title: 'Full' } }, { codec_type: 'subtitle', codec_name: 'hdmv_pgs_subtitle' }, { codec_type: 'video', codec_name: 'mjpeg', disposition: { attached_pic: 1 } }] });
  ok('LIB-32: ffprobe read: format, streams, no cover picture', pr.container === 'matroska' && pr.duration === 1440.5 && pr.streams.length === 4 && pr.streams[0].fps === 23.976 && pr.streams[1].lang === 'jpn' && pr.streams[0].isDefault);
  ok('LIB-15: the list\'s facts', JSON.stringify(L.probeFacts(pr)) === '{"subs":["ASS","PGS"],"fps":23.976}');
  const txt = L.probeText('Ep.mkv', '/a/Ep.mkv', 2048, pr, { general: 'General', video: 'Video', audio: 'Audio', subtitle: 'Subtitles', other: 'Other' }, { bytes: (n) => `${n} B`, time: (s) => `${s}s` });
  ok('LIB-32: the text copied or shared', /^General\n  Ep\.mkv\n  \/a\/Ep\.mkv\n  matroska/.test(txt) && /Subtitles #2\n  PGS/.test(txt) && /Audio #1\n  opus\n  2 ch\n  48000 Hz\n  jpn/.test(txt), txt);

  // ---- LIB-35
  const sh = L.shortsOf(lib, { maxMin: 2, horizontal: true, folders: [], blocked: [] });
  ok('LIB-35: upright clips, and short level ones when asked', sh.map((v) => v.id).join() === '1,2,7' && L.shortsOf(lib, { maxMin: 2, horizontal: false, folders: [], blocked: [] }).map((v) => v.id).join() === '7');
  ok('LIB-35: a turned picture counts as it is seen', L.shortsOf([V(1, '/a/r.mp4', { width: 1920, height: 1080, rot: 90, duration: 600_000 })], { maxMin: 1, horizontal: false, folders: [], blocked: [] }).length === 1);
  ok('LIB-35: source folders and blocked ones', L.shortsOf(lib, { maxMin: 2, horizontal: true, folders: ['/sdcard/DCIM'], blocked: [] }).length === 1 && L.shortsOf(lib, { maxMin: 2, horizontal: true, folders: [], blocked: ['/sdcard/DCIM/Camera/clip.mp4'] }).length === 2);
  const a = L.shuffled([1, 2, 3, 4, 5, 6, 7, 8], 42); ok('LIB-35: a shuffle kept by its seed, every item once', JSON.stringify(a) === JSON.stringify(L.shuffled([1, 2, 3, 4, 5, 6, 7, 8], 42)) && [...a].sort().join() === '1,2,3,4,5,6,7,8' && JSON.stringify(a) !== JSON.stringify(L.shuffled([1, 2, 3, 4, 5, 6, 7, 8], 7)));

  // ---- LIB-29
  const tree = { '/s': [['Movies', 1], ['.hidden', 1], ['Anime', 1], ['Android', 1], ['top.mkv', 0]], '/s/Movies': [['a.mkv', 0], ['b.txt', 0]], '/s/.hidden': [['h.mp4', 0]], '/s/Anime': [['.nomedia', 0], ['ep.mkv', 0], ['.dot.mkv', 0]], '/s/Android': [['data', 1]], '/s/Android/data': [['x.mp4', 0]] };
  const list = async (d) => (tree[d] ?? []).map(([n, dir]) => ({ name: n, path: `${d}/${n}`, dir: !!dir, size: 10, mtime: 5 }));
  tree['/storage/emulated/0'] = tree['/s']; for (const k of Object.keys(tree)) if (k.startsWith('/s/')) tree['/storage/emulated/0' + k.slice(2)] = tree[k];
  const w0 = await L.walk(['/storage/emulated/0'], list, { hidden: false, nomedia: false }); ok('LIB-29: plain walk: no dot-folders, no .nomedia folders, no Android/', w0.map((v) => v.name).sort().join() === 'a.mkv,top.mkv', w0.map((v) => v.name));
  ok('LIB-29: a folder added by hand is walked whole (Android/ only skipped at a storage\'s top)', (await L.walk(['/s/Android'], list, { hidden: false, nomedia: false })).length === 1);
  const w1 = await L.walk(['/storage/emulated/0'], list, { hidden: true, nomedia: true, known: new Set(['/storage/emulated/0/Movies/a.mkv']), onlyOdd: true });
  ok('LIB-29: only what the index leaves out — .nomedia and dot-folders —, Android/ never', w1.map((v) => v.name).sort().join() === '.dot.mkv,ep.mkv,h.mp4' && w1.every((v) => v.walked && v.dir), w1.map((v) => v.path));
  ok('LIB-29: limits held', (await L.walk(['/s'], list, { hidden: true, nomedia: true, maxDirs: 1 })).length === 1);

  // ---- LIB-21 (the player's memory)
  const Pr = await load('player/prefs.ts');
  localStorage.removeItem(P.pk('kt.player.memory'));
  Pr.remember('/v/one.mkv', { pos: 5 }); ok('LIB-21: remembered normally', !!Pr.memoryOf('/v/one.mkv'));
  Pr.historyFrom(true); localStorage.setItem('kt.videos.lib', JSON.stringify({ historyExternal: false })); Pr.remember('/v/ext.mkv', { pos: 5 });
  ok('LIB-21: a video from another app kept out when asked', !Pr.memoryOf('/v/ext.mkv')); Pr.historyFrom(false);
  localStorage.setItem('kt.videos.lib', JSON.stringify({ historyMax: 3 })); for (let i = 0; i < 5; i++) Pr.remember(`/v/c${i}.mkv`, { pos: i });
  ok('LIB-21: the cap chosen, the oldest let go', Pr.history().length === 3 && !Pr.memoryOf('/v/one.mkv'));
  localStorage.setItem('kt.videos.lib', JSON.stringify({ historyMax: 0 })); for (let i = 0; i < 400; i++) Pr.remember(`/v/n${i}.mkv`, { pos: i });
  ok('LIB-21: no limit: past the old 300, nothing silently dropped', Pr.history().length === 403);
  localStorage.setItem('kt.settings', JSON.stringify({ incognito: true })); const Pi = await load('player/prefs.ts'); Pi.remember('/v/secret.mkv', { pos: 1 }); ok('LIB-21: Incognito (Settings → Privacy): nothing kept', !Pi.memoryOf('/v/secret.mkv') && Pi.history().length === 403);

  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
