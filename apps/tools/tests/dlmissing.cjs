// node tests/dlmissing.cjs — «Remove the ones whose files are gone» (downloads/missing.ts): a finished torrent is looked
// for by its own files where they are (a batch placed by the folder layout has no folder of the torrent's name), and
// counted gone only when none of them is there. Pure.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); if (!c) fails++; };
const ls = {}; global.localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } };
const load = (f) => { const o = esb.buildSync({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const m = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports, require); return m.exports; };
ls['kt.dl.relocated'] = JSON.stringify({ 't3:0': '/lib/Show/a.mkv' });   // (read once a second: set before the first look)
const M = load('downloads/missing.ts');
const file = (index, p, priority = 1) => ({ index, path: p, size: 1, done: 1, priority });
const placed = { id: 't1', kind: 'torrent', name: 'Wrapper', dir: '/dl/Anime/Show', state: 'done', source: {}, meta: { placed: true, placePaths: { 0: 'Show - 01.mkv', 1: 'Show - 02.mkv' } }, files: [file(0, 'Show - 01.mkv'), file(1, 'Show - 02.mkv', 0)] };
const ps = M.presencePaths(placed, placed.name);
ok('a placed batch: its wanted file in the show folder', JSON.stringify(ps) === JSON.stringify(['/dl/Anime/Show/Show - 01.mkv']), ps);
ok('never the wrapper folder', !ps.some((p) => p.includes('Wrapper')), ps);
const plain = { id: 't2', kind: 'torrent', name: 'Pack', dir: '/dl', state: 'done', source: {}, files: [file(0, 'Pack/a.mkv'), file(1, 'Pack/b.mkv')] };
ok('a plain batch: its files in its own folder', JSON.stringify(M.presencePaths(plain, plain.name)) === JSON.stringify(['/dl/Pack/a.mkv', '/dl/Pack/b.mkv']), M.presencePaths(plain, plain.name));
const moved = { ...plain, id: 't3' };
ok('a file moved into the layout later: where it is now', M.presencePaths(moved, moved.name)[0] === '/lib/Show/a.mkv', M.presencePaths(moved, moved.name));
const http = { id: 'h', kind: 'http', name: 'x.zip', dir: '/dl/', state: 'done', source: {}, files: [] };
ok('a video goes by its title: its file, in its list\'s folder', JSON.stringify(M.presencePaths({ kind: 'video', dir: '/dl', name: 'T', files: [{ index: 0, path: 'List/T.mp4', priority: 1 }] }, 'T')) === JSON.stringify(['/dl/List/T.mp4']));
ok('a file download: its folder and name', JSON.stringify(M.presencePaths(http, 'x.zip')) === JSON.stringify(['/dl/x.zip']));
const noFiles = { ...plain, files: [] };
ok('a torrent whose files are not listed: its folder, as before', JSON.stringify(M.presencePaths(noFiles, 'Pack')) === JSON.stringify(['/dl/Pack']));
// Gone only when none is there (the disk asked once, the lists flattened in order).
const lists = [['/a', '/b'], ['/c'], ['/d', '/e']];
const g = M.goneOf(lists, [false, true, false, false, false]);
ok('one of two there: kept; none there: gone', JSON.stringify(g) === JSON.stringify([false, true, true]), g);
console.log(fails ? `dlmissing: ${fails} FAILED` : 'dlmissing: all passed'); process.exit(fails ? 1 : 0);
