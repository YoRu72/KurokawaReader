// node tests/tvseason.cjs (EPMENU): a series' season downloaded episode by episode (src/tv/seasonDownload.ts), pure —
//   the episodes still to fetch (none of their own download or a failed one; another title's or another season's
//   never counted; seen ones left out when asked), each handed on two at a time and never more, in their order, a
//   failure (false or thrown) counted without stopping the rest, the progress told after each, and a stop honoured.
//   (D6) The season pack: which releases are packs, each episode matched to its file (S01E01–E12, a double episode,
//   duplicates and extras refused), one add with only those files, an existing same-hash download given them instead,
//   and an episode in a pack seen by its ring (downloads/epDlState taskFor).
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
  // ---- (D6) season packs
  ok('pack: a hash and a season, no episode', S.isSeasonPack({ hash: 'ab', title: 'Severance.S01.1080p.WEB-DL.x265' }, 1));
  ok('pack: a multi-season pack holding the season', S.isSeasonPack({ hash: 'ab', title: 'Severance S01-S02 Complete 1080p' }, 2));
  ok('not a pack: an episode', !S.isSeasonPack({ hash: 'ab', title: 'Severance.S01E03.1080p.WEB' }, 1));
  ok('not a pack: another season', !S.isSeasonPack({ hash: 'ab', title: 'Severance.S02.1080p' }, 1));
  ok('not a pack: a link', !S.isSeasonPack({ hash: 'ab', url: 'https://x/y.mkv', title: 'Severance.S01.1080p' }, 1));
  ok('not a pack: no hash', !S.isSeasonPack({ title: 'Severance.S01.1080p' }, 1));
  const files = [{ index: 0, path: 'Sev.S01/Sev.S01E01.1080p.mkv' }, { index: 1, path: 'Sev.S01/Sev.S01E01.1080p.srt' }, { index: 2, path: 'Sev.S01/Sev.S01E02.1080p.mkv' }, { index: 3, path: 'Sev.S01/sample-Sev.S01E02.mkv' },
    { index: 4, path: 'Sev.S01/Sev.S01E03E04.1080p.mkv' }, ...Array.from({ length: 8 }, (_, i) => ({ index: 5 + i, path: `Sev.S01/Sev.S01E${String(i + 5).padStart(2, '0')}.1080p.mkv` })), { index: 13, path: 'Sev.S01/Featurette.mkv' }];
  const pf = S.packFiles(files, eps);
  ok('pack files: E01–E12 matched to their videos (a double episode once)', JSON.stringify(pf.picks.map((p) => [p.ep.episode, p.idx])) === JSON.stringify([[1, 0], [2, 2], [3, 4], [5, 5], [6, 6], [7, 7], [8, 8], [9, 9], [10, 10], [11, 11], [12, 12]]), pf.picks.map((p) => [p.ep.episode, p.idx]));
  ok('pack files: E04 in E03\'s file is missing, not taken twice', JSON.stringify(pf.missing.map((e) => e.episode)) === '[4]', pf.missing);
  const calls = []; const info = { name: 'Sev.S01', infoHash: 'ab', total: 1, files: files.map((f) => ({ ...f, size: 100 })) };
  const io = (tasks) => ({ tasks, info: async (s) => { calls.push(['info', s.magnet]); return info; }, add: async (s, fs) => { calls.push(['add', fs]); }, setFiles: async (id, p) => { calls.push(['setFiles', id, p]); } });
  const want = eps.filter((e) => [2, 5, 6].includes(e.episode));
  const r1 = await S.fromPack(want, { magnet: 'magnet:?xt=urn:btih:AB' }, 'AB', io([]));
  ok('fromPack: torrent read once, one add with only the episodes\' files', JSON.stringify(calls) === JSON.stringify([['info', 'magnet:?xt=urn:btih:AB'], ['add', [2, 5, 6]]]) && r1.queued === 3 && !r1.missing.length, { calls, r1 });
  calls.length = 0;
  const here = { id: 'pk', kind: 'torrent', name: 'Sev.S01', source: { magnet: 'magnet:?xt=urn:btih:ab' }, dir: '/d', state: 'downloading', done: 0, total: 1, files: files.map((f) => ({ ...f, size: 100, done: 0, priority: f.index === 0 ? 1 : 0 })), meta: { imdbId: 'tt1', season: 1, batch: true } };
  const r2b = await S.fromPack(want, { magnet: 'magnet:?xt=urn:btih:ab' }, 'ab', io([here]));
  ok('fromPack: the same torrent here → its files widened (E01 kept), no second add', calls.length === 2 && calls[1][0] === 'setFiles' && calls[1][1] === 'pk' && calls[1][2].join('') === '10100110000000' && r2b.queued === 3, calls);
  calls.length = 0;
  const r3 = await S.fromPack([{ season: 1, episode: 40 }], { magnet: 'm' }, 'cd', io([]));
  ok('fromPack: nothing of the pack wanted → no add, all missing', calls.length === 1 && r3.queued === 0 && r3.missing.length === 1, { calls, r3 });
  // (The ring: an episode inside the pack is that file's download; one the pack skips is nothing.)
  const packT = { ...here, files: here.files.map((f) => ({ ...f, priority: [0, 2, 5].includes(f.index) ? 1 : 0, done: f.index === 0 ? 100 : f.index === 2 ? 40 : 0 })) };
  const pending = S.pendingTv('tt1', eps.slice(0, 6), [packT]).map((e) => e.episode);
  ok('pending: the pack\'s episodes are had', JSON.stringify(pending) === '[3,4,6]', pending);
  // (SEASON-DBR) The pack through debrid: each episode's own file asked, two at a time; a link naming another episode,
  // none, or an add that fails leaves the episode missing for the one-by-one path.
  ok('fileIsEpisode: SxxEyy, a plain number, a name that says nothing; another episode not', S.fileIsEpisode('Show.S01E03.mkv', { season: 1, episode: 3 }) && S.fileIsEpisode('[Grp] Show - 03 [1080p].mkv', { season: 1, episode: 3 }) && S.fileIsEpisode('', { season: 1, episode: 3 }) && !S.fileIsEpisode('Show.S01E04.mkv', { season: 1, episode: 3 }) && !S.fileIsEpisode('Show.S02E03.mkv', { season: 1, episode: 3 }));
  let live = 0, peak = 0; const added = [];
  const linkFor = async (e) => { live++; peak = Math.max(peak, live); await new Promise((r) => setTimeout(r, 5)); live--; return e.episode === 2 ? null : { link: { name: e.episode === 3 ? 'Show.S01E04.mkv' : `Show.S01E0${e.episode}.mkv` } }; };
  const dv = await S.packViaDebrid([1, 2, 3, 4, 5].map((n) => ({ season: 1, episode: n })), linkFor, async (e) => { if (e.episode === 5) throw new Error('disk'); added.push(e.episode); });
  ok('packViaDebrid: E1 and E4 added; E2 (no link), E3 (another file) and E5 (add failed) missing, in order; two at a time', dv.queued === 2 && added.sort().join() === '1,4' && dv.missing.map((e) => e.episode).join() === '2,3,5' && peak === 2, { dv, added, peak });
  const sv = await S.packViaDebrid([{ season: 1, episode: 1 }], linkFor, async () => {}, { stop: () => true });
  ok('packViaDebrid: stopped → nothing asked, all missing', sv.queued === 0 && sv.missing.length === 1);
  console.log(`${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();
