// node tests/batchuse.cjs
// The batch in use (src/streams/batch.ts, anime/epIndex.ts, anime/watch.ts episodeFile, tv/fileEps.ts, anime/auto.ts
// fitsFor, subs/search.ts): an episode streamed from a batch makes it the one to go on in; what it holds told by its name,
// then by its files; one episode's own source takes its place unless it only filled in for one the batch lacks; a pack's
// other file is its own episode, not the first one's again (the fault that fetched the episode being watched from
// another release); a pack without the episode gives no file, never another's; a release naming another episode is not
// taken however sure its source; a finished torrent is not whole for a file left out of it; a series' files by season and
// episode; subtitle packs before single episodes, but not when one is picked by itself. Pure: nothing is asked of a site.
const path = require('node:path'); const esb = require('esbuild'); const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const mem = new Map(); globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, String(v)), removeItem: (k) => void mem.delete(k), key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
globalThis.window = globalThis; globalThis.document = { documentElement: { classList: { contains: () => false, toggle() {}, add() {}, remove() {} }, style: { setProperty() {} }, dataset: {} }, querySelector: () => null, addEventListener() {}, baseURI: 'http://x/', createElement: () => ({ style: {}, classList: { add() {} }, setAttribute() {}, append() {} }) }; globalThis.addEventListener ??= () => {}; globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} }); globalThis.location ??= { href: 'http://x/', hash: '', search: '' };
const contents = ["export * as B from './streams/batch';", "export * as E from './anime/epIndex';", "export * as W from './anime/watch';", "export * as A from './anime/auto';", "export * as F from './tv/fileEps';", "export * as P from './player/source';", "export { rankForEpisode } from './subs/search';"].join('\n');
const H = 'a'.repeat(40), H2 = 'b'.repeat(40);
const file = (index, p, o = {}) => ({ index, path: p, size: 100, done: 0, priority: 1, ...o });
const task = (files, meta, o = {}) => ({ id: 't', name: 'x', kind: 'torrent', state: 'downloading', source: { magnet: `magnet:?xt=urn:btih:${H}` }, files, total: 0, done: 0, meta, ...o });
(async () => {
  const out = await esb.build({ stdin: { contents, resolveDir: SRC, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', external: ['*.css'], loader: { '.svg': 'text', '.wasm': 'empty', '.png': 'empty', '.ttf': 'empty', '.woff2': 'empty' }, logLevel: 'error' });
  const m = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require); const { B, E, W, A, F, P, rankForEpisode } = m.exports;
  // ---- the batch in use
  const note = (id, at, title, hash, batch, o = {}) => B.noteSource(id, at, { title, hash, link: '', provider: 'p', batch, ...o });
  note('tt1', { season: 2, episode: 3 }, 'Show S02 1080p', H, true);
  ok('a season pack played is the batch in use for that season', !!B.sameBatch('tt1', 2, 4) && !B.sameBatch('tt1', 3, 1) && !B.sameBatch('tt2', 2, 4));
  B.noteFiles('tt1', H, 3, [{ season: 2, episode: 3 }, { season: 2, episode: 4 }, { season: 2, episode: 6 }], { season: 2, episode: 3 });
  ok('…its files seen: only what they hold', !!B.sameBatch('tt1', 2, 4) && !B.sameBatch('tt1', 2, 5) && !!B.sameBatch('tt1', 2, 6));
  note('tt1', { season: 2, episode: 5 }, 'Show S02E05 1080p', H2, false);
  ok('…another source for the episode it lacks leaves it in use', B.batchInUse('tt1')?.hash === H);
  note('tt1', { season: 2, episode: 6 }, 'Show S02E06 1080p', H2, false);
  ok('…another source for one it holds takes its place', !B.batchInUse('tt1') && B.lastSource('tt1')?.hash === H2);
  note('anime:7', { season: 1, episode: 1 }, '[G] Show S2 (01-12) [1080p]', H, true);
  ok('an anime: the entry is one season whatever the release calls it; a range is kept to', !!B.sameBatch('anime:7', 1, 12) && !B.sameBatch('anime:7', 1, 13) && JSON.parse(mem.get('kt.watchPick'))['7'].hash === H);
  // (A second season's batch numbered from the first: episode 2 is its «14», by its name, its files and the file played.)
  note('anime:9', { season: 1, episode: 1 }, '[G] Show (13-24) [1080p]', H, true);
  ok('a batch counted from the first season is gone on in, by its name alone', !!B.sameBatch('anime:9', 1, 2));
  B.noteFiles('anime:9', H, 3, [1, 2, 3].map((episode) => ({ episode })), { season: 1, episode: 1 });
  B.noteDownload('anime:9', { ...task([13, 14, 15].map((n, i) => file(i, `P/Show - ${n}.mkv`)), {}), name: '[G] Show (13-24) [1080p]' }, { season: 1, episode: 1 }, [1, 14, 15].map((episode) => ({ season: 1, episode })), false);
  ok('…and its files’ own numbers do not take that back', !!B.sameBatch('anime:9', 1, 2) && !B.sameBatch('anime:9', 1, 4) && E.episodeInName('P/Show - 14.mkv') === 14);
  note('anime:8', { season: 1, episode: 1 }, '[G] Film [1080p]', H, true); B.noteFiles('anime:8', H, 1, [], { season: 1, episode: 1 });
  ok('one video in it: no batch after all', !B.batchInUse('anime:8'));
  B.noteStream({ parentId: 'tt3', season: 1, episode: 1 }, { sourceName: 'Add-on', url: `https://x.test/resolve/svc/${H}/null/0/Show.S01E01.mkv`, description: 'Show S01 COMPLETE 1080p\nShow.S01E01.mkv', size: 10, cached: {}, release: { title: 'Show.S01E01.mkv', link: '', hash: '', size: 10 } });
  ok('an add-on’s own link to a pack’s file: the torrent told by its address, the pack by its text', B.sameBatch('tt3', 1, 2)?.hash === H && B.batchInUse('tt3').direct === true && B.batchInUse('tt3').title === 'Show S01 COMPLETE 1080p');
  // ---- a pack's files
  const show = { id: 7, titles: ['Show'], episodes: 12, season: 1, offset: 0 };
  const pack = task([file(0, 'P/Show - 01.mkv', { done: 100 }), file(1, 'P/Show - 02.mkv', { size: 300 }), file(2, 'P/Show - 03.mkv', { priority: 0 })], { anilistId: 7, episode: 1 });
  ok('a pack streamed for episode 1: its larger second file is episode 2, not 1 again', E.episodeOfFile(pack, 1) === 2 && E.episodeOfFile(pack, 0) === 1, [E.episodeOfFile(pack, 0), E.episodeOfFile(pack, 1)]);
  ok('…and the index knows both', JSON.stringify(E.taskFileEps(pack, show)) === '{"0":[1],"1":[2],"2":[3]}', E.taskFileEps(pack, show));
  ok('the episode’s file of a pack', W.episodeFile(pack, 3, show) === 2);
  ok('…none when the pack lacks it — never another episode in its place', W.episodeFile(pack, 9, show) === -1);
  const s2 = task([25, 26, 27].map((n, i) => file(i, `P/Show - ${n}.mkv`)), {});
  ok('…numbered from the first season (its length not known): the first number is episode 1', W.episodeFile(s2, 2, { ...show, season: 2, episodes: 12 }) === 1);
  ok('…one episode with its opening: the episode', W.episodeFile(task([file(0, 'Show - NCOP.mkv', { size: 900 }), file(1, 'Show - 25.mkv')], {}), 1, show) === 1);
  const half = task([file(0, 'a - 01.mkv', { done: 100 }), file(1, 'a - 02.mkv', { priority: 0 })], {}, { state: 'done' });
  ok('a finished torrent is whole for its files, not for one left out of it', P.fileComplete(half, 0) && !P.fileComplete(half, 1));
  const tv = task([file(0, 'Show.S01E01.mkv'), file(1, 'Show.S01E02.mkv'), file(2, 'Extras/x.mkv')], { imdbId: 'tt1', season: 1, episode: 1 });
  ok('a series’ pack: each file its own episode', F.tvEpisodeOfFile(tv, 1).episode === 2 && F.tvEpisodeOfFile(tv, 0).episode === 1 && F.tvEpisodeOfFile(tv, 2).episode === undefined);
  ok('…«1x02», the folder’s season', JSON.stringify(F.tvFileEps({ files: [file(0, 'Show 1x02.mkv'), file(1, 'Season 3/Show - 04.mkv')] }, 1).map((e) => [e.season, e.episode])) === '[[1,2],[3,4]]', F.tvFileEps({ files: [file(0, 'Show 1x02.mkv'), file(1, 'Season 3/Show - 04.mkv')] }, 1));
  // ---- a release for an episode
  const rel = (title, o = {}) => ({ title, link: '', hash: H, size: 1, seeders: 5, leechers: 0, downloads: 0, accuracy: 'high', provider: 'p', ...o }); const c = { resolution: '', group: '', dub: 'any', require: '', avoid: '', subLangs: [], count: 12, offset: 24 };
  ok('a sure match that names another episode is not taken', !A.pickFor([rel('[G] Show - 04 [1080p].mkv')], 5, c) && !A.pickFor([rel('[G] Show - 06 [1080p].mkv')], 5, c));
  ok('…its own number, or the one counted from the first season, is', !!A.pickFor([rel('[G] Show - 05 [1080p].mkv')], 5, c) && !!A.pickFor([rel('[G] Show - 29 [1080p].mkv')], 5, c) && !A.pickFor([rel('[G] Show - 30 [1080p].mkv')], 5, c));
  ok('…a batch with no number is not one episode', !A.pickFor([rel('[G] Show [1080p]', { type: 'batch' })], 5, c));
  // ---- subtitles
  const sub = (title, o = {}) => ({ addon: 'a', site: 's', title, language: 'en', url: `http://x/${title}`, ...o });
  const rs = [sub('Show - 05.srt', { episode: 5, downloads: 900 }), sub('Show - 05 other.ass', { episode: 5 }), sub('Show 01-12.zip', { archive: 'zip' }), sub('Show 13-24.zip', { archive: 'zip' }), sub('Show Season 2.zip', { archive: 'zip', season: 2 })];
  const order = async (o) => (await rankForEpisode(rs, { langs: ['en'], episode: 5, season: 1, hi: false, ...o })).map((x) => x.r.title);
  const got = await order({}); ok('subtitles: the pack holding the episode first, then the episode’s own; packs of other episodes after', got[0] === 'Show 01-12.zip' && got.indexOf('Show - 05.srt') < got.indexOf('Show 13-24.zip') && got.indexOf('Show - 05.srt') < got.indexOf('Show Season 2.zip'), got);
  ok('…picked by itself: the episode’s own first', (await order({ single: true }))[0].startsWith('Show - 05'));
  console.log(fails ? `${fails} FAILED` : 'ALL OK'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
