// node tests/dllayout.cjs (AN3-E): the download folder layout, pure — no browser, no disk (a fake file system).
//   names made safe for Windows (characters, reserved names, trailing dots, long titles), the sections and their
//   overrides (and Reset), show folders told apart only when two shows collide, seasons, films with their year, the
//   whole-path limit, a batch's wrapper folder dropped (extras under Extras/, a mixed batch kept together when unsure),
//   subtitles named after the episode and found again, the move: dry run, run (never over a file, size checked,
//   resumable), undo; the episode index seeing files under an old root and the new one.
const esbuild = require('esbuild'); const path = require('node:path');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); } };
const src = path.join(__dirname, '..', 'src');
const out = esbuild.buildSync({ stdin: { contents: `export * from ${JSON.stringify(path.join(src, 'downloads/layout'))}; export { buildIndex } from ${JSON.stringify(path.join(src, 'anime/epIndex'))};`, resolveDir: src, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node' });
const m = {}; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports = {}, require); const L = m.exports;

/* ---------- names: ≥ 40 cases ---------- */
const N = [
  ['Lantern Keeper', 'Lantern Keeper'], ['Lantern: Keeper', 'Lantern Keeper'], ['What? Why!', 'What Why!'], ['A/B\\C', 'A B C'], ['<Tag> "Quote"', 'Tag Quote'],
  ['Pipe|Star*', 'Pipe Star'], ['Trailing dots...', 'Trailing dots'], ['Trailing space   ', 'Trailing space'], ['  Leading', 'Leading'], ['Tab\tand\nnewline', 'Tab and newline'],
  ['CON', 'CON_'], ['con', 'con_'], ['PRN', 'PRN_'], ['AUX', 'AUX_'], ['NUL', 'NUL_'], ['COM1', 'COM1_'], ['COM9', 'COM9_'], ['LPT1', 'LPT1_'], ['LPT9', 'LPT9_'], ['nul.txt', 'nul.txt_'],
  ['CONSOLE', 'CONSOLE'], ['Com10', 'Com10'], ['', '_'], ['...', '_'], ['???', '_'], ['Many    spaces', 'Many spaces'], ['Ünïcödé ok', 'Ünïcödé ok'], ['灯守り', '灯守り'], ['حارس الفانوس', 'حارس الفانوس'], ['Re:Zero − Starting Life', 'Re Zero − Starting Life'],
  ['Show (2026)', 'Show (2026)'], ['Ep. 05.mkv', 'Ep. 05.mkv'], ['name.', 'name'], ['a\u0007bell', 'a bell'], ['x'.repeat(200), 'x'.repeat(80)],
];
for (const [i, want] of N) { const got = L.safeName(i); ok(`safeName ${JSON.stringify(i).slice(0, 30)}`, got === want, { got, want }); }
{ const long = `${'Very Long Title '.repeat(10)}.mkv`; const g = L.safeName(long); ok('long name keeps its extension within the cap', g.endsWith('.mkv') && [...g].length <= 80, g); }
ok('no name has a forbidden character', N.every(([i]) => !/[<>:"/\\|?*\u0000-\u001f]/.test(L.safeName(i))));

/* ---------- sections, overrides, reset ---------- */
const W = { root: 'D:\\Media' };
ok('section paths under KurokawaTools (Windows separators)', L.sectionDir(W, 'anime') === 'D:\\Media\\KurokawaTools\\Anime' && L.sectionDir(W, 'tv') === 'D:\\Media\\KurokawaTools\\TV' && L.sectionDir(W, 'movies') === 'D:\\Media\\KurokawaTools\\Movies' && L.sectionDir(W, 'other') === 'D:\\Media\\KurokawaTools\\Downloads');
ok('a section overridden', L.sectionDir({ ...W, anime: 'E:\\Anime\\' }, 'anime') === 'E:\\Anime');
ok('reset = override removed → back under the root', L.sectionDir({ ...W }, 'anime') === 'D:\\Media\\KurokawaTools\\Anime');
ok('no root, no override: no layout', L.sectionDir({}, 'anime') === undefined);
ok('POSIX root', L.sectionDir({ root: '/home/u/Videos' }, 'other') === '/home/u/Videos/KurokawaTools/Downloads');
// (Owner's example read literally: episodes straight in the show's folder, no «Episodes» folder; Subtitles only when asked.)
const tk = {};
ok('anime show folder', L.animeDir(W, { id: 'al1', title: 'Lantern Keeper', year: 2026 }, tk) === 'D:\\Media\\KurokawaTools\\Anime\\Lantern Keeper');
ok('same show again: same folder', L.animeDir(W, { id: 'al1', title: 'Lantern Keeper', year: 2026 }, tk) === 'D:\\Media\\KurokawaTools\\Anime\\Lantern Keeper');
ok('another show with the same title: (year) added', L.animeDir(W, { id: 'al2', title: 'Lantern Keeper', year: 2019 }, tk) === 'D:\\Media\\KurokawaTools\\Anime\\Lantern Keeper (2019)');
ok('a third with the same title and year: its id added', L.animeDir(W, { id: 'al3', title: 'Lantern Keeper', year: 2019 }, tk) === 'D:\\Media\\KurokawaTools\\Anime\\Lantern Keeper [al3]');
ok('collision is case-blind (Windows)', L.animeDir(W, { id: 'al4', title: 'LANTERN KEEPER' }, tk).endsWith('[al4]'));
ok('TV season folder', L.tvDir(W, { id: 'tt1', title: 'Harbor Lights' }, 2, {}) === 'D:\\Media\\KurokawaTools\\TV\\Harbor Lights\\Season 02');
ok('TV season 10', L.tvDir(W, { id: 'tt1', title: 'Harbor Lights' }, 10, {}).endsWith('Season 10'));
ok('movie with year', L.movieDir(W, { id: 'tt9', title: 'Paper Moon Rising', year: 2024 }, {}) === 'D:\\Media\\KurokawaTools\\Movies\\Paper Moon Rising (2024)');
ok('movie without year', L.movieDir(W, { id: 'tt9', title: 'Paper Moon Rising' }, {}) === 'D:\\Media\\KurokawaTools\\Movies\\Paper Moon Rising');
ok('movie unsafe title', L.movieDir(W, { id: 'tt8', title: 'What: If?', year: 2020 }, {}).endsWith('What If (2020)'));
ok('subtitles folder', L.subsDirOf('D:\\Media\\KurokawaTools\\Anime\\Lantern Keeper') === 'D:\\Media\\KurokawaTools\\Anime\\Lantern Keeper\\Subtitles');
ok('other downloads', L.otherDir(W) === 'D:\\Media\\KurokawaTools\\Downloads');
/* ---------- the path limit ---------- */
{ const dir = 'D:\\Media\\KurokawaTools\\Anime\\' + 'Long'.repeat(20); const p = L.fitPath(dir, `${'Episode name '.repeat(20)}05 [1080p].mkv`); ok('full path ≤ 259 with the extension kept', p.length <= 259 && p.endsWith('.mkv'), p.length); }
{ const dir = 'D:\\' + 'Deep\\'.repeat(40) + 'Show'; const p = L.fitPath(dir, 'Show - 05.mkv'); ok('a very deep folder still fits', p.length <= 259 && p.endsWith('.mkv'), p.length); }
ok('a short path is left alone', L.fitPath('D:\\A', 'b.mkv') === 'D:\\A\\b.mkv');

/* ---------- a batch placed ---------- */
const B = [
  { index: 0, path: '[Made Up] Lantern Keeper (01-02)/[Made Up] Lantern Keeper - 01.mkv', eps: [1] },
  { index: 1, path: '[Made Up] Lantern Keeper (01-02)/[Made Up] Lantern Keeper - 02.mkv', eps: [2] },
  { index: 2, path: '[Made Up] Lantern Keeper (01-02)/[Made Up] Lantern Keeper - 01.ass' },
  { index: 3, path: '[Made Up] Lantern Keeper (01-02)/Extras/[Made Up] Lantern Keeper - NCOP1.mkv', extra: true },
  { index: 4, path: '[Made Up] Lantern Keeper (01-02)/Fonts/Made Up Sans.ttf' },
];
const pb = L.placeBatch(B);
ok('wrapper folder found and dropped', pb.wrapper === '[Made Up] Lantern Keeper (01-02)');
ok('episodes straight in the show folder', pb.to[0] === '[Made Up] Lantern Keeper - 01.mkv' && pb.to[1] === '[Made Up] Lantern Keeper - 02.mkv');
ok('the batch\'s own subtitle beside its episode', pb.to[2] === '[Made Up] Lantern Keeper - 01.ass');
ok('extras under Extras/', pb.to[3] === 'Extras/[Made Up] Lantern Keeper - NCOP1.mkv');
ok('fonts keep their folder', pb.to[4] === 'Fonts/Made Up Sans.ttf');
ok('no wrapper when files sit at the top', L.placeBatch([{ index: 0, path: 'a - 01.mkv', eps: [1] }, { index: 1, path: 'b - 02.mkv', eps: [2] }]).wrapper === null);
const mixed = [{ index: 0, path: 'Mix/Lantern Keeper - 01.mkv', eps: [1] }, { index: 1, path: 'Mix/Harbor Lights - 01.mkv', otherShow: true }];
ok('mixed batch, the index sure: the other show\'s file left for its own folder', L.placeBatch(mixed, true).to[1] === '' && L.placeBatch(mixed, true).mixed);
ok('mixed batch, not sure: kept together', L.placeBatch(mixed, false).to[0] === 'Lantern Keeper - 01.mkv' && L.placeBatch(mixed, false).to[1] === 'Harbor Lights - 01.mkv');

/* ---------- subtitles named after the episode, found again ---------- */
ok('subtitle name', L.subName('D:\\x\\[Made Up] Lantern Keeper - 05 [1080p].mkv', 'AR', '.ass') === '[Made Up] Lantern Keeper - 05 [1080p].ar.ass');
ok('subtitle name, no language', L.subName('ep.mkv', '', 'srt') === 'ep.und.srt');
const subs = ['D:\\S\\Subtitles\\[Made Up] Lantern Keeper - 05 [1080p].ar.ass', 'D:\\S\\Subtitles\\[Made Up] Lantern Keeper - 05 [1080p].en.srt', 'D:\\S\\Subtitles\\[Made Up] Lantern Keeper - 06 [1080p].ar.ass', 'D:\\S\\Subtitles\\notes.txt'];
const found = L.subsFor('D:\\S\\[Made Up] Lantern Keeper - 05 [1080p].mkv', subs);
ok('pickup: the episode\'s subtitles in its show\'s Subtitles folder, every language, nothing else', found.length === 2 && found.every((x) => x.includes(' - 05 ')), found);

/* ---------- the move: dry run, run, resume, never overwrite, undo ---------- */
const fsys = new Map([['/old/a.mkv', 100], ['/old/b.mkv', 200], ['/old/c.mkv', 50], ['/new/Anime/Show/c.mkv', 50]]);
const moves = [];
const FS = { exists: async (p) => fsys.has(p), size: async (p) => fsys.get(p) ?? -1, mkdirp: async () => undefined, move: async (f, t) => { moves.push([f, t]); fsys.set(t, fsys.get(f)); fsys.delete(f); } };
const tasks = [
  { id: 't1', state: 'done', files: [{ index: 0, path: 'a.mkv', size: 100, done: 100, priority: 1 }], from: () => '/old/a.mkv', dest: '/new/Anime/Show' },
  { id: 't2', state: 'done', files: [{ index: 0, path: 'b.mkv', size: 200, done: 200, priority: 1 }], from: () => '/old/b.mkv', dest: '/new/Anime/Show' },
  { id: 't3', state: 'done', files: [{ index: 0, path: 'c.mkv', size: 50, done: 50, priority: 1 }], from: () => '/old/c.mkv', dest: '/new/Anime/Show' },
  { id: 't4', state: 'seeding', files: [{ index: 0, path: 'd.mkv', size: 9, done: 9, priority: 1 }], from: () => '/old/d.mkv', dest: '/new/Anime/Show' },
  { id: 't5', state: 'downloading', files: [{ index: 0, path: 'e.mkv', size: 9, done: 1, priority: 1 }], from: () => '/old/e.mkv', dest: '/new/Anime/Show' },
  { id: 't6', state: 'done', files: [{ index: 0, path: 'f.mkv', size: 9, done: 9, priority: 1 }], from: () => '/new/Anime/Show/f.mkv', dest: '/new/Anime/Show' },
];
const plan = L.planMove(tasks);
ok('dry run: 3 files, 350 bytes', plan.items.length === 3 && plan.bytes === 350, plan);
ok('dry run: seeding and running left, already in place skipped', plan.skipped.some((x) => x.taskId === 't4' && x.why === 'seeding') && plan.skipped.some((x) => x.taskId === 't5' && x.why === 'active') && plan.skipped.some((x) => x.taskId === 't6' && x.why === 'same'));
ok('dry run touches nothing', moves.length === 0);
const prog = []; const done = new Set();
(async () => {
  const r = await L.runMove(plan.items, FS, (d, t) => prog.push([d, t]), done);
  ok('run: two moved', r.moved.length === 2 && fsys.has('/new/Anime/Show/a.mkv') && fsys.has('/new/Anime/Show/b.mkv'));
  ok('run: never over an existing file', r.failed.length === 1 && r.failed[0].why === 'exists' && fsys.get('/old/c.mkv') === 50);
  ok('run: progress in bytes of the total', prog.length === 2 && prog[1][0] === 300 && prog[1][1] === 350, prog);
  // (Resumed: the moves done before are skipped, not repeated.)
  const before = moves.length; const r2 = await L.runMove(plan.items.slice(0, 2), FS, undefined, done);
  ok('resume: nothing moved twice', moves.length === before && r2.moved.length === 2);
  // (A size that does not match after the move is reported.)
  const bad = { ...FS, size: async () => 1 }; fsys.set('/old/z.mkv', 5);
  const r3 = await L.runMove([{ taskId: 'z', fileIdx: 0, from: '/old/z.mkv', to: '/new/z.mkv', size: 5 }], bad);
  ok('size checked after the move', r3.failed[0]?.why === 'size');
  ok('a missing source said', (await L.runMove([{ taskId: 'y', fileIdx: 0, from: '/old/none.mkv', to: '/new/none.mkv', size: 1 }], FS)).failed[0].why === 'missing');
  const u = await L.runMove(L.undoItems(r), FS);
  ok('undo: moved back', u.moved.length === 2 && fsys.has('/old/a.mkv') && fsys.has('/old/b.mkv') && !fsys.has('/new/Anime/Show/a.mkv'));
  // (A batch's plan with its placement: wrapper dropped.)
  const bp = L.planMove([{ id: 'b', state: 'done', files: B.map((f) => ({ ...f, size: 1, done: 1, priority: 1 })), from: (i) => `/dl/${B[i].path}`, dest: '/lib/Anime/Lantern Keeper', place: pb }]);
  ok('batch plan: episodes into the show folder, extras under Extras', bp.items.find((x) => x.fileIdx === 0).to === '/lib/Anime/Lantern Keeper/[Made Up] Lantern Keeper - 01.mkv' && bp.items.find((x) => x.fileIdx === 3).to === '/lib/Anime/Lantern Keeper/Extras/[Made Up] Lantern Keeper - NCOP1.mkv');
  // (The episode index sees a show's files under the old root and the new one alike.)
  const show = { id: 7, titles: ['Lantern Keeper'], episodes: 12 };
  const ix = L.buildIndex({ show, tasks: [], disk: [{ path: '/old/KurokawaTools/Anime/Lantern Keeper/Lantern Keeper - 01.mkv', name: 'Lantern Keeper - 01.mkv', size: 9 }, { path: '/new/KurokawaTools/Anime/Lantern Keeper/Lantern Keeper - 02.mkv', name: 'Lantern Keeper - 02.mkv', size: 9 }], aired: 12 });
  ok('index: files in the old and the new root', ix.eps.get(1)?.state === 'ondisk' && ix.eps.get(2)?.state === 'ondisk');
  console.log(`${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();
