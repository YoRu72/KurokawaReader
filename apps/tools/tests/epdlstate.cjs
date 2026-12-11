// node tests/epdlstate.cjs (EPDL): an episode's download state for its ring, pure — each task state and each anime
//   episode state mapped, the percentage (a 3% floor is the ring's, not this), and a title's task found for an episode
//   or a film (one running before one done, one done before one failed; another title's never).
const esbuild = require('esbuild'); const path = require('node:path');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); } };
const src = path.join(__dirname, '..', 'src');
const out = esbuild.buildSync({ stdin: { contents: `export * from ${JSON.stringify(path.join(src, 'downloads/epDlState'))};`, resolveDir: src, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node' });
const m = {}; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports = {}, require); const E = m.exports;

const task = (state, o = {}) => ({ id: o.id ?? 't1', kind: 'torrent', name: 'x', source: {}, dir: '/d', state, done: o.done ?? 42, total: o.total ?? 100, downSpeed: 0, upSpeed: 0, files: [], meta: { imdbId: 'tt1', ...(o.meta ?? {}) } });
const want = { queued: 'queued', metadata: 'downloading', checking: 'downloading', downloading: 'downloading', paused: 'paused', done: 'done', seeding: 'done', failed: 'failed' };
for (const [s, k] of Object.entries(want)) ok(`task ${s} → ${k}`, E.epDl(task(s)).kind === k, E.epDl(task(s)));
ok('pct of a running task', E.epDl(task('downloading')).pct === 42);
ok('done is 100%', E.epDl(task('done', { done: 10 })).pct === 100);
ok('no total: 0%', E.epDl(task('downloading', { total: 0 })).pct === 0);
ok('task id and file index kept', (() => { const s = E.epDl(task('paused', { id: 'z', meta: { fileIdx: 3 } })); return s.taskId === 'z' && s.fileIdx === 3; })());
ok('nothing → none', E.epDl(undefined).kind === 'none' && E.epDl(null).pct === 0);

const ep = (state, o = {}) => ({ ep: 1, state, inBatch: false, copies: [], have: 0, watched: false, ...o });
const wantEp = { none: 'none', gone: 'none', queued: 'queued', downloading: 'downloading', paused: 'paused', partly: 'paused', downloaded: 'done', ondisk: 'done' };
for (const [s, k] of Object.entries(wantEp)) ok(`episode ${s} → ${k}`, E.epDl(ep(s)).kind === k, E.epDl(ep(s)));
ok('episode pct', E.epDl(ep('downloading', { pct: 37 })).pct === 37);
ok('partly: its parts', E.epDl(ep('partly', { parts: { done: 1, total: 4 } })).pct === 25);
ok('episode best task copy', (() => { const s = E.epDl(ep('downloading', { pct: 5, best: { kind: 'task', taskId: 'q', fileIdx: 2 } })); return s.taskId === 'q' && s.fileIdx === 2; })());
ok('disk copy: no task id', E.epDl(ep('ondisk', { best: { kind: 'disk', path: '/a' } })).taskId === undefined);

const ts = [
  task('failed', { id: 'f', meta: { season: 1, episode: 2 } }), task('done', { id: 'd', meta: { season: 1, episode: 2 } }),
  task('downloading', { id: 'r', meta: { season: 1, episode: 3 } }), task('done', { id: 'd3', meta: { season: 1, episode: 3 } }),
  task('done', { id: 'mv' }), task('downloading', { id: 'other', meta: { imdbId: 'tt9', season: 1, episode: 2 } })];
ok('done before failed', E.taskFor(ts, 'tt1', 1, 2)?.id === 'd');
ok('running before done', E.taskFor(ts, 'tt1', 1, 3)?.id === 'r');
ok('film: only the task with no season or episode', E.taskFor(ts, 'tt1')?.id === 'mv');
ok('none for an episode not had', E.taskFor(ts, 'tt1', 2, 1) === undefined);
ok('another title never', E.taskFor(ts, 'tt9')  === undefined && E.taskFor(ts, 'tt9', 1, 2)?.id === 'other');

// (D6) A season pack (one torrent, meta.batch): the episode's own file — its progress, done once whole —; a file skipped is nothing.
{ const pk = { id: 'pk', kind: 'torrent', name: 'S01', source: {}, dir: '/d', state: 'downloading', done: 150, total: 300, files: [{ index: 0, path: 'S01/Show.S01E01.mkv', size: 100, done: 100, priority: 1 }, { index: 1, path: 'S01/Show.S01E02.mkv', size: 100, done: 50, priority: 1 }, { index: 2, path: 'S01/Show.S01E03.mkv', size: 100, done: 0, priority: 0 }], meta: { imdbId: 'tt5', season: 1, batch: true } };
  const e1 = E.taskFor([pk], 'tt5', 1, 1), e2 = E.taskFor([pk], 'tt5', 1, 2);
  ok('pack: E01 whole → done, its file', e1?.id === 'pk' && E.epDl(e1).kind === 'done' && e1.meta.fileIdx === 0 && e1.meta.episode === 1, e1);
  ok('pack: E02 half → downloading 50 %', E.epDl(e2).kind === 'downloading' && E.epDl(e2).pct === 50, E.epDl(e2));
  ok('pack: E03 skipped → nothing; another season → nothing', E.taskFor([pk], 'tt5', 1, 3) === undefined && E.taskFor([pk], 'tt5', 2, 1) === undefined);
  ok('pack: files not read yet → the pack itself', E.taskFor([{ ...pk, files: [] }], 'tt5', 1, 7)?.id === 'pk');
  ok('pack: a single download of the episode first', E.taskFor([pk, { ...pk, id: 'one', files: [], meta: { imdbId: 'tt5', season: 1, episode: 2 } }], 'tt5', 1, 2)?.id === 'one'); }
console.log(`${passes} passed, ${fails} failed`); if (fails) process.exit(1);
