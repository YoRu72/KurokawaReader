// node tests/tvseason.cjs (EPMENU): a series' season downloaded episode by episode (src/tv/seasonDownload.ts), pure —
//   the episodes still to fetch (none of their own download or a failed one; another title's or another season's
//   never counted; seen ones left out when asked), each handed on two at a time and never more, in their order, a
//   failure (false or thrown) counted without stopping the rest, the progress told after each, and a stop honoured.
const esbuild = require('esbuild'); const path = require('node:path');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); } };
const src = path.join(__dirname, '..', 'src');
const out = esbuild.buildSync({ stdin: { contents: `export * from ${JSON.stringify(path.join(src, 'tv/seasonDownload'))};`, resolveDir: src, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node' });
const m = {}; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports = {}, require); const S = m.exports;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const task = (id, state, meta) => ({ id, kind: 'torrent', name: 'x', source: {}, dir: '/d', state, done: 1, total: 2, downSpeed: 0, upSpeed: 0, files: [], meta: { imdbId: 'tt1', ...meta } });
const eps = Array.from({ length: 12 }, (_, i) => ({ season: 1, episode: i + 1 }));
const tasks = [task('a', 'done', { season: 1, episode: 1 }), task('b', 'downloading', { season: 1, episode: 2 }), task('c', 'queued', { season: 1, episode: 3 }), task('d', 'paused', { season: 1, episode: 4 }),
  task('e', 'failed', { season: 1, episode: 5 }), task('f', 'done', { season: 2, episode: 6 }), { ...task('g', 'done', { season: 1, episode: 7 }), meta: { imdbId: 'tt9', season: 1, episode: 7 } }, task('h', 'seeding', { season: 1, episode: 8 })];
const pend = S.pendingTv('tt1', eps, tasks).map((e) => e.episode);
ok('pending: no download, or a failed one; another season\'s or title\'s not counted', JSON.stringify(pend) === '[5,6,7,9,10,11,12]', pend);
const unseen = S.pendingTv('tt1', eps, tasks, (e) => e.episode <= 9).map((e) => e.episode);
ok('pending, the seen left out', JSON.stringify(unseen) === '[10,11,12]', unseen);
ok('nothing pending → empty', S.pendingTv('tt1', [{ season: 1, episode: 1 }], tasks).length === 0);
ok('at most two at once', S.MAX_AT_ONCE === 2);

(async () => {
  // (Each add takes a while; the most running at once is counted; 6 fails, 7 throws.)
  let now = 0, most = 0; const order = []; const prog = [];
  const r = await S.perEpisode(eps, async (e) => { now++; most = Math.max(most, now); order.push(e.episode); await sleep(10 + (e.episode % 3) * 7); now--; if (e.episode === 7) throw new Error('x'); return e.episode !== 6; }, { onProgress: (d, n) => prog.push([d, n]) });
  ok('never more than two at once', most === 2, most);
  ok('started in their order', JSON.stringify(order) === JSON.stringify(eps.map((e) => e.episode)), order);
  ok('12 total, 10 queued, 2 failed (false, thrown)', r.total === 12 && r.queued === 10 && r.failed === 2, r);
  ok('progress told after each, up to 12 of 12', prog.length === 12 && prog[11][0] === 12 && prog.every((x, i) => x[0] === i + 1 && x[1] === 12), prog);
  // (A stop: what has not started is left.)
  let started = 0; let stop = false;
  const r2 = await S.perEpisode(eps, async () => { started++; if (started === 3) stop = true; await sleep(5); return true; }, { stop: () => stop });
  ok('a stop leaves the rest unstarted', started === 3 && r2.queued === 3, { started, r2 });
  // (The limiter on its own: three tasks, a limit of one → in turn.)
  const L = S.limiter(1); const seq = []; await Promise.all([1, 2, 3].map((i) => L(async () => { seq.push(`+${i}`); await sleep(3); seq.push(`-${i}`); })));
  ok('limiter(1) runs one after another', seq.join(' ') === '+1 -1 +2 -2 +3 -3', seq);
  ok('empty → nothing, no calls', JSON.stringify(await S.perEpisode([], async () => { throw new Error('no'); })) === JSON.stringify({ total: 0, queued: 0, failed: 0 }));
  console.log(`${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();
