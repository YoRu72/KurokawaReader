// node tests/epindex.cjs (AN3): the episode index, pure — no browser, no engine, no network. Made-up shows and groups.
//   the file-name parser on a table of made-up names (episodes, ranges, multi-episode files, decimals, specials and
//   extras, versions, checksums, parts, seasons, scene-style dotted names); a file mapped to a show (absolute numbering
//   brought into the second season, another season, another show in a mixed folder, a film's one file);
//   the index: a single download, a batch with its kept map, an older batch without one (derived), a half-finished
//   batch by each file's own progress, a deleted file, two versions, two groups, specials as extras, the disk, the
//   summary; «download the missing ones» never fetching what is had or coming; the batch picker's preselection;
//   the kept episode art's week (fresh, old) and older task metas still read (migration).
const esbuild = require('esbuild'); const path = require('node:path');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); } };
const src = path.join(__dirname, '..', 'src');
const entry = `export * from ${JSON.stringify(path.join(src, 'anime/epIndex'))}; export * from ${JSON.stringify(path.join(src, 'anime/anitomy'))};`;
const out = esbuild.buildSync({ stdin: { contents: entry, resolveDir: src, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node' });
const m = {}; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports = {}, require); const E = m.exports;

/* ---------- the parser: ≥ 60 made-up names ---------- */
const P = [
  ['[Lumen] Starlit Cafe - 01 [1080p].mkv', { episode: 1, group: 'Lumen', resolution: '1080p' }],
  ['[Lumen] Starlit Cafe - 12 [720p].mkv', { episode: 12, resolution: '720p' }],
  ['[Lumen] Starlit Cafe - 05v2 [1080p][ABCD1234].mkv', { episode: 5, version: 2, crc: 'ABCD1234' }],
  ['[Lumen] Starlit Cafe - 05 [1080p][ABCD1234].mkv', { episode: 5, crc: 'ABCD1234', version: undefined }],
  ['[Lumen] Starlit Cafe - 07v3.mkv', { episode: 7, version: 3 }],
  ['[Lumen] Starlit Cafe - 05 [v2][1080p].mkv', { episode: 5, version: 2 }],
  ['[Lumen] Starlit Cafe - 01-12 [1080p] [Batch]', { episode: 1, episodeEnd: 12, batch: true }],
  ['[Lumen] Starlit Cafe (01-12) [1080p]', { episode: 1, episodeEnd: 12, batch: true }],
  ['[Lumen] Starlit Cafe - 01-02 [1080p].mkv', { episode: 1, episodeEnd: 2 }],
  ['[Lumen] Starlit Cafe - 01~03 [1080p].mkv', { episode: 1, episodeEnd: 3 }],
  ['Starlit Cafe - 11.5 [720p].mkv', { episode: 11.5, extra: 'sp' }],
  ['Starlit Cafe - 06.5.mkv', { episode: 6.5, extra: 'sp' }],
  ['[Lumen] Starlit Cafe - NCOP1 [1080p].mkv', { episode: undefined, extra: 'ncop' }],
  ['[Lumen] Starlit Cafe - NCED [1080p].mkv', { extra: 'nced' }],
  ['[Lumen] Starlit Cafe - NC OP2 [1080p].mkv', { extra: 'ncop' }],
  ['[Lumen] Starlit Cafe - Creditless Opening [1080p].mkv', { extra: 'ncop' }],
  ['[Lumen] Starlit Cafe - OP1 [1080p].mkv', { extra: 'op' }],
  ['[Lumen] Starlit Cafe - ED2 [1080p].mkv', { extra: 'ed' }],
  ['[Lumen] Starlit Cafe - PV1 [1080p].mkv', { extra: 'pv' }],
  ['[Lumen] Starlit Cafe - CM03 [1080p].mkv', { extra: 'cm' }],
  ['[Lumen] Starlit Cafe - Menu01 [1080p].mkv', { extra: 'menu' }],
  ['[Lumen] Starlit Cafe - SP1 [1080p].mkv', { extra: 'sp' }],
  ['[Lumen] Starlit Cafe - SP02 [1080p].mkv', { extra: 'sp' }],
  ['[Lumen] Starlit Cafe - OVA 02 [1080p].mkv', { extra: 'ova' }],
  ['[Lumen] Starlit Cafe - OAD [1080p].mkv', { extra: 'ova' }],
  ['[Lumen] Starlit Cafe - Recap [1080p].mkv', { extra: 'recap' }],
  ['[Lumen] Starlit Cafe - Preview 03 [1080p].mkv', { extra: 'preview' }],
  ['Starlit.Cafe.S00E02.1080p.WEB-DL.mkv', { season: 0, episode: 2, extra: 'sp' }],
  ['Starlit.Cafe.S01E04.1080p.WEB-DL.DDP5.1.H.264-GRP.mkv', { title: 'Starlit Cafe', season: 1, episode: 4, resolution: '1080p' }],
  ['Starlit.Cafe.S02E03.720p.WEB.mkv', { season: 2, episode: 3 }],
  ['Starlit Cafe S02E03 [1080p].mkv', { season: 2, episode: 3 }],
  ['Starlit Cafe S2 - 25 [1080p].mkv', { season: 2, episode: 25 }],
  ['Starlit Cafe Season 2 - 04 [1080p].mkv', { season: 2, episode: 4 }],
  ['Starlit Cafe 2nd Season - 04 [1080p].mkv', { season: 2, episode: 4 }],
  ['[Lumen] Starlit Cafe - 05 Part 2 [1080p].mkv', { episode: 5, part: 2 }],
  ['[Lumen] Starlit Cafe - 05 Part 1 [1080p].mkv', { episode: 5, part: 1 }],
  ['[Lumen] Starlit Cafe - 05 pt.2 [1080p].mkv', { episode: 5, part: 2 }],
  ['Starlit Cafe - 05a.mkv', { episode: 5, part: 1 }],
  ['Starlit Cafe - 05b.mkv', { episode: 5, part: 2 }],
  ['Starlit Cafe Part 2 - 03 [1080p].mkv', { episode: 3, part: undefined }],
  ['[Lumen] Starlit Cafe - Episode 8 [1080p].mkv', { episode: 8 }],
  ['[Lumen] Starlit Cafe - EP09 [1080p].mkv', { episode: 9 }],
  ['[Lumen] Starlit Cafe E10 [1080p].mkv', { episode: 10 }],
  ['[Lumen] Starlit Cafe - 100 [1080p].mkv', { episode: 100 }],
  ['[Lumen] Starlit Cafe - 1001 [1080p].mkv', { episode: 1001 }],
  ['[Lumen] Starlit Cafe [2160p].mkv', { episode: undefined, resolution: '2160p' }],
  ['[Lumen] Starlit Cafe - 03 [4K].mkv', { episode: 3, resolution: '2160p' }],
  ['[Lumen] Starlit Cafe - 03 [1920x1080].mkv', { episode: 3, resolution: '1080p' }],
  ['[Lumen] Starlit Cafe - 03 (BD 1080p HEVC FLAC) [12345678].mkv', { episode: 3, crc: undefined }],
  ['[Lumen] Starlit Cafe - 03 (BD 1080p HEVC FLAC) [DEADBEEF].mkv', { episode: 3, crc: 'DEADBEEF' }],
  ['Starlit_Cafe_-_06_[1080p].mkv', { episode: 6 }],
  ['[Lumen] Starlit Cafe (2026) - 02 [1080p].mkv', { episode: 2, year: 2026 }],
  ['[Lumen] Starlit Cafe - 02 [Dual Audio][1080p].mkv', { episode: 2 }],
  ['[Lumen] Starlit Cafe The Movie [1080p].mkv', { episode: undefined, extra: undefined }],
  ['[Lumen] Starlit Cafe Complete [1080p]', { batch: true }],
  ['[Lumen] Starlit Cafe S01 [1080p] [Batch]', { batch: true, season: 1 }],
  ['[Kite Subs] Moonlit Harbor - 04 [1080p].mkv', { episode: 4, group: 'Kite Subs', title: 'Moonlit Harbor' }],
  ['[Kite Subs] Moonlit Harbor - 04v2 [720p].mkv', { episode: 4, version: 2, resolution: '720p' }],
  ['Moonlit Harbor - 13 (Season Finale) [1080p].mkv', { episode: 13 }],
  ['Moonlit Harbor - 07 [1080p] [Ed Edition].mkv', { episode: 7, extra: undefined }],
  ['[Lumen] Ed and Op Show - 03 [1080p].mkv', { episode: 3, extra: undefined }],
  ['[Lumen] Starlit Cafe - Specials [1080p].mkv', { extra: 'sp' }],
  ['[Lumen] Starlit Cafe - Sample.mkv', { extra: 'sample' }],
];
for (const [name, want] of P) { const p = E.parseFilename(name); const bad = Object.entries(want).filter(([k, v]) => p[k] !== v); ok(`parse ${name}`, !bad.length, { got: p, bad }); }
ok(`parser table has ≥ 60 names (${P.length})`, P.length >= 60);
ok('extra by folder', E.extraKind('[Lumen] Starlit Cafe (BD)/Extras/Clean opening.mkv') === 'other' || E.extraKind('Show/NCOP/Thing.mkv') === 'ncop');
ok('episode under a «Bonus» folder stays an episode', E.extraKind('Show/Bonus/Starlit Cafe - 03.mkv', 3) === undefined);

/* ---------- a file mapped to a show ---------- */
const S1 = { id: 1, titles: ['Starlit Cafe', 'Hoshizora Kissa'], episodes: 24, season: 1 };
const S2 = { id: 2, titles: ['Starlit Cafe Season 2', 'Starlit Cafe 2nd Season'], episodes: 12, season: 2, offset: 24 };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
ok('S1 plain', eq(E.mapFile('[Lumen] Starlit Cafe - 05 [1080p].mkv', S1).eps, [5]));
ok('S2 absolute 25 → 1', eq(E.mapFile('[Lumen] Starlit Cafe - 25 [1080p].mkv', S2).eps, [1]));
ok('S2 absolute 36 → 12', eq(E.mapFile('[Lumen] Starlit Cafe - 36 [1080p].mkv', S2).eps, [12]));
ok('S2 seasonal 03 stays 3', eq(E.mapFile('[Lumen] Starlit Cafe S2 - 03 [1080p].mkv', S2).eps, [3]));
ok('S2 absolute with S2 tag', eq(E.mapFile('Starlit Cafe S2 - 25 [1080p].mkv', S2).eps, [1]));
ok('S1 file is wrong for S2', E.mapFile('Starlit.Cafe.S01E05.1080p.mkv', S2).wrong === true);
ok('S01E25 (absolute in a pack) → S2E01', eq(E.mapFile('Starlit.Cafe.S01E25.1080p.mkv', S2).eps, [1]));
ok('beyond the count is wrong', E.mapFile('[Lumen] Starlit Cafe - 40 [1080p].mkv', S2).wrong === true);
ok('season folder decides', E.mapFile('Pack/Season 1/Starlit Cafe - 05.mkv', S2).wrong === true && eq(E.mapFile('Pack/Season 2/Starlit Cafe - 05.mkv', S2).eps, [5]));
ok('multi-episode file 01-02', eq(E.mapFile('[Lumen] Starlit Cafe - 01-02 [1080p].mkv', S1).eps, [1, 2]));
ok('S2 multi-episode absolute 25-26', eq(E.mapFile('[Lumen] Starlit Cafe - 25-26 [1080p].mkv', S2).eps, [1, 2]));
ok('decimal is an extra', E.mapFile('Starlit Cafe - 11.5.mkv', S1).extra === 'sp' && !E.mapFile('Starlit Cafe - 11.5.mkv', S1).eps.length);
ok('NCOP is an extra', E.mapFile('[Lumen] Starlit Cafe - NCOP1.mkv', S1).extra === 'ncop');
const MOVIE = { id: 3, titles: ['Starlit Cafe the Movie'], episodes: 1, movie: true };
ok('film: its one file is episode 1', eq(E.mapFile('[Lumen] Starlit Cafe the Movie [1080p].mkv', MOVIE).eps, [1]));
ok('version and group kept', E.mapFile('[Lumen] Starlit Cafe - 05v2 [1080p].mkv', S1).version === 2 && E.mapFile('[Lumen] Starlit Cafe - 05v2 [1080p].mkv', S1).group === 'Lumen');
// (Mixed folder: another show's files with the same numbers never matched by number alone.)
const mixed = [{ index: 0, path: 'Mix/[Lumen] Starlit Cafe - 01.mkv' }, { index: 1, path: 'Mix/[Lumen] Starlit Cafe - 02.mkv' }, { index: 2, path: 'Mix/[Kite Subs] Moonlit Harbor - 01.mkv' }, { index: 3, path: 'Mix/[Kite Subs] Moonlit Harbor - 02.mkv' }];
const fe = E.fileEpsOf(mixed, S1);
ok('mixed folder: own show mapped', eq(fe['0'], [1]) && eq(fe['1'], [2]), fe);
ok('mixed folder: other show left out', eq(fe['2'], []) && eq(fe['3'], []), fe);
ok('titles that cannot be told: names decide', eq(E.fileEpsOf([{ index: 0, path: 'Pack/01.mkv' }, { index: 1, path: 'Pack/02.mkv' }], S1), { 0: [1], 1: [2] }));

/* ---------- the index ---------- */
let id = 0; const F = (p, size, done, priority = 1) => ({ path: p, size, done, priority });
const T = (o) => { const files = (o.files || []).map((f, i) => ({ ...f, index: f.index ?? i })); return { id: o.id || `t${++id}`, kind: 'torrent', name: o.name || 'x', source: {}, dir: o.dir || '/dl', state: o.state || 'downloading', done: o.done ?? 0, total: o.total ?? 0, downSpeed: o.speed ?? 0, upSpeed: 0, files, addedAt: 1, meta: { anilistId: o.show ?? 1, ...(o.meta || {}) }, engine: 'native' }; };
const GB = 1e9;
// single episode download, done
const single = T({ name: 'Single', state: 'done', meta: { episode: 3 }, files: [F('[Lumen] Starlit Cafe - 03 [1080p].mkv', GB, GB)] });
// batch with kept map (absolute numbers would fail by name alone)
const batchKept = T({ name: 'Pack', state: 'downloading', meta: { batch: true, fileEps: { 0: [1], 1: [2], 2: [] } }, files: [F('Pack/weird-a.mkv', GB, GB), F('Pack/weird-b.mkv', GB, GB / 4), F('Pack/NCOP.mkv', 1e8, 0)] , speed: 5e6 });
const ix1 = E.buildIndex({ show: S1, tasks: [single, batchKept], aired: 12, watched: 1, quality: '1080' });
ok('single: downloaded', ix1.eps.get(3)?.state === 'downloaded' && ix1.eps.get(3).best.fileIdx === 0);
ok('batch kept map: file complete → downloaded at once', ix1.eps.get(1)?.state === 'downloaded', ix1.eps.get(1));
ok('batch kept map: own per-file %', ix1.eps.get(2)?.state === 'downloading' && ix1.eps.get(2).pct === 25 && ix1.eps.get(2).inBatch, ix1.eps.get(2));
ok('batch: one active file carries the speed', ix1.eps.get(2).speed === 5e6);
ok('watched flag', ix1.eps.get(1).watched === true && ix1.eps.get(3).watched === false);
// older batch without fileEps (derived from names), per-file progress, waiting files
const old = T({ name: '[Lumen] Starlit Cafe (01-04)', state: 'downloading', meta: { batch: true }, files: [F('[Lumen] Starlit Cafe (01-04)/[Lumen] Starlit Cafe - 01 [1080p].mkv', GB, GB), F('[Lumen] Starlit Cafe (01-04)/[Lumen] Starlit Cafe - 02 [1080p].mkv', GB, GB / 2), F('[Lumen] Starlit Cafe (01-04)/[Lumen] Starlit Cafe - 03 [1080p].mkv', GB, 0), F('[Lumen] Starlit Cafe (01-04)/[Lumen] Starlit Cafe - 04 [1080p].mkv', GB, 0, 0), F('[Lumen] Starlit Cafe (01-04)/[Lumen] Starlit Cafe - 01 [1080p].ass', 1e4, 1e4), F('[Lumen] Starlit Cafe (01-04)/Extras/[Lumen] Starlit Cafe - NCED [1080p].mkv', 1e8, 1e8)] });
let derivedCalls = 0; const ix2 = E.buildIndex({ show: S1, tasks: [old], aired: 12, fileEps: (t) => { derivedCalls++; return E.fileEpsOf(t.files, S1); } });
ok('old batch: derived map asked', derivedCalls === 1);
ok('old batch: ep1 downloaded with subtitle', ix2.eps.get(1)?.state === 'downloaded' && ix2.eps.get(1).best.sub === true, ix2.eps.get(1));
ok('old batch: ep2 its own 50 %', ix2.eps.get(2)?.state === 'downloading' && ix2.eps.get(2).pct === 50);
ok('old batch: ep3 waiting in batch', ix2.eps.get(3)?.state === 'queued' && ix2.eps.get(3).inBatch, ix2.eps.get(3));
ok('old batch: ep4 left out (not wanted) is none', !ix2.eps.get(4) || ix2.eps.get(4).state === 'none');
ok('extras listed apart, never episodes', ix2.extras.length === 1 && ix2.extras[0].kind === 'nced');
ok('summary counts', ix2.summary.downloaded === 1 && ix2.summary.downloading === 2 && ix2.summary.missing === 9, ix2.summary);
// paused
const paused = T({ state: 'paused', meta: { episode: 7 }, files: [F('[Lumen] Starlit Cafe - 07.mkv', GB, GB / 10)] });
ok('paused episode', E.buildIndex({ show: S1, tasks: [paused] }).eps.get(7).state === 'paused');
// metadata stage single episode
ok('magnet details still coming: queued', E.buildIndex({ show: S1, tasks: [T({ state: 'metadata', meta: { episode: 8 }, files: [] })] }).eps.get(8).state === 'queued');
// deleted file
const del = T({ name: 'Del', state: 'done', dir: '/dl', meta: { episode: 9 }, files: [F('[Lumen] Starlit Cafe - 09.mkv', GB, GB)] });
const ix3 = E.buildIndex({ show: S1, tasks: [del], gone: new Set(['/dl/[Lumen] Starlit Cafe - 09.mkv']) });
ok('deleted outside the app: gone', ix3.eps.get(9).state === 'gone', ix3.eps.get(9));
ok('gone is not had', !E.haveSet(ix3).has(9));
// two versions, two groups
const v1 = T({ state: 'done', meta: { episode: 5 }, files: [F('[Lumen] Starlit Cafe - 05 [1080p].mkv', GB, GB)] });
const v2 = T({ state: 'done', meta: { episode: 5 }, files: [F('[Lumen] Starlit Cafe - 05v2 [1080p].mkv', GB, GB)] });
const g2 = T({ state: 'done', meta: { episode: 5 }, files: [F('[Kite Subs] Starlit Cafe - 05 [720p].mkv', GB / 2, GB / 2)] });
const ix4 = E.buildIndex({ show: S1, tasks: [v1, g2, v2], quality: '1080' });
const e5 = ix4.eps.get(5);
ok('v2 beats v1 of the same group', e5.best.version === 2 && e5.copies.find((c) => c.version === 1 && c.group === 'Lumen').superseded === true, e5);
ok('two groups kept: copies counted (v1 superseded not counted)', e5.have === 2 && e5.copies.length === 3, e5.have);
const ix4b = E.buildIndex({ show: S1, tasks: [v1, g2], quality: '720' });
ok('quality preference picks the copy', ix4b.eps.get(5).best.group === 'Kite Subs');
// parts
const parts = T({ state: 'downloading', meta: { batch: true }, files: [F('[Lumen] Starlit Cafe - 06 Part 1.mkv', GB, GB), F('[Lumen] Starlit Cafe - 06 Part 2.mkv', GB, GB / 3)] });
const e6 = E.buildIndex({ show: S1, tasks: [parts] }).eps.get(6);
ok('partly (1 of 2)', e6.state === 'partly' && e6.parts.done === 1 && e6.parts.total === 2, e6);
// absolute numbering, season 2 batch derived
const s2b = T({ show: 2, state: 'done', meta: { batch: true }, files: [F('[Lumen] Starlit Cafe - 25 [1080p].mkv', GB, GB), F('[Lumen] Starlit Cafe - 26 [1080p].mkv', GB, GB)] });
const ix5 = E.buildIndex({ show: S2, tasks: [s2b], aired: 12 });
ok('absolute numbering: 25,26 → 1,2', ix5.eps.get(1)?.state === 'downloaded' && ix5.eps.get(2)?.state === 'downloaded' && !ix5.eps.get(25));
// mixed folder task
const mix = T({ state: 'done', meta: { batch: true }, files: mixed.map((x) => F(x.path, GB, GB)) });
const ix6 = E.buildIndex({ show: S1, tasks: [mix] });
ok('mixed folder: only the show\'s two', [...ix6.eps.values()].filter((e) => e.state === 'downloaded').length === 2);
// disk files
const disk = [{ path: '/media/Starlit Cafe/[Lumen] Starlit Cafe - 10 [1080p].mkv', name: '[Lumen] Starlit Cafe - 10 [1080p].mkv', size: GB }, { path: '/media/x/[Kite Subs] Moonlit Harbor - 11.mkv', name: '[Kite Subs] Moonlit Harbor - 11.mkv', size: GB }, { path: '/dl/[Lumen] Starlit Cafe - 03 [1080p].mkv', name: '[Lumen] Starlit Cafe - 03 [1080p].mkv', size: GB }];
const ix7 = E.buildIndex({ show: S1, tasks: [single], disk });
ok('disk: on disk, not the app\'s', ix7.eps.get(10)?.state === 'ondisk');
ok('disk: another show never matched by number', !ix7.eps.get(11));
ok('disk: the app\'s own file not counted twice', ix7.eps.get(3).copies.length === 1);
// task of another show ignored
ok('another show\'s task ignored', !E.buildIndex({ show: S1, tasks: [T({ show: 99, state: 'done', meta: { episode: 1 }, files: [F('a.mkv', 1, 1)] })] }).eps.size);
// failed task with nothing: none
ok('failed with nothing: not had', !E.haveSet(E.buildIndex({ show: S1, tasks: [T({ state: 'failed', meta: { episode: 2 }, files: [F('[Lumen] Starlit Cafe - 02.mkv', GB, 0)] })] })).has(2));

/* ---------- «download the missing ones»: never what is had or coming ---------- */
const all = E.buildIndex({ show: S1, tasks: [single, batchKept, old, paused], disk, aired: 12 });
const miss = E.missingEps(all, 1, 12);
const had = E.haveSet(all);
ok('missing never includes had/coming', miss.every((n) => !had.has(n)), { miss, had: [...had] });
ok('missing list exact', JSON.stringify(miss) === JSON.stringify([4, 5, 6, 8, 9, 11, 12]), miss);

/* ---------- the batch picker's preselection ---------- */
const files = [...Array.from({ length: 6 }, (_, i) => ({ index: i, path: `[Lumen] Starlit Cafe (BD)/[Lumen] Starlit Cafe - 0${i + 1} [1080p].mkv` })), { index: 6, path: '[Lumen] Starlit Cafe (BD)/[Lumen] Starlit Cafe - 02 [1080p].ass' }, { index: 7, path: '[Lumen] Starlit Cafe (BD)/[Lumen] Starlit Cafe - 04 [1080p].ass' }, { index: 8, path: '[Lumen] Starlit Cafe (BD)/Extras/[Lumen] Starlit Cafe - NCOP1.mkv' }, { index: 9, path: '[Lumen] Starlit Cafe (BD)/Fonts/Made Up Sans.ttf' }];
const pm = E.pickMissing(files, new Set([1, 2, 3]), S1);
ok('preselect: only missing episodes ticked', JSON.stringify(pm.keep) === JSON.stringify([3, 4, 5, 7, 9]), pm);
ok('preselect: skipped said', JSON.stringify(pm.skipped) === JSON.stringify([1, 2, 3]));

/* ---------- migration: an older task meta (no fileEps, no batch flag, extra keys) still read ---------- */
const legacy = { id: 'L1', kind: 'torrent', name: 'Legacy', source: { magnet: 'magnet:?xt=urn:btih:abc' }, dir: '/dl', state: 'done', done: GB, total: GB, downSpeed: 0, upSpeed: 0, files: [{ index: 0, path: '[Lumen] Starlit Cafe - 02 [1080p].mkv', size: GB, done: GB, priority: 1 }], addedAt: 1, meta: { anilistId: 1, title: 'Starlit Cafe', provider: 'x', hash: 'abc' }, engine: 'native' };
ok('legacy task without episode or fileEps: mapped by name', E.buildIndex({ show: S1, tasks: [legacy] }).eps.get(2)?.state === 'downloaded');
const legacy2 = { ...legacy, id: 'L2', meta: { anilistId: 1, episode: 4, fileIdx: 0 }, files: [{ index: 0, path: 'oddname.mkv', size: GB, done: GB, priority: 1 }] };
ok('legacy single-episode task: its episode whatever the name', E.buildIndex({ show: S1, tasks: [legacy2] }).eps.get(4)?.state === 'downloaded');

/* ---------- real release names (a live Nyaa test, tests/data/nyaa-titles.json): 4-digit SxxEyyyy, a trailing scene
   group, season and multi-season packs, a show named by a number, a year range, a year after the title, v2 ---------- */
// (auto.ts and providers.ts bundled whole; the browser globals they touch when loaded, made up.)
globalThis.window ??= globalThis; window.addEventListener ??= () => {}; window.removeEventListener ??= () => {};
{ const mem = new Map(); globalThis.localStorage ??= { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear(), key: () => null, get length() { return mem.size; } }; }
globalThis.sessionStorage ??= globalThis.localStorage;
(async () => {
const autoOut = await esbuild.build({ stdin: { contents: `export { pickFor, subFit, seasonOfShow } from './anime/auto'; export { releaseTags } from './anime/providers';`, resolveDir: src, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'error', loader: { '.ttf': 'file', '.woff2': 'file', '.png': 'file', '.svg': 'text', '.css': 'text', '.wasm': 'file' }, outdir: 'x' });
const A = {}; new Function('module', 'exports', 'require', autoOut.outputFiles[0].text)(A, A.exports = {}, require); const AU = A.exports;
const NY = require('./data/nyaa-titles.json');
for (const [name, want] of NY) {
  const p = E.parseFilename(name); const tags = AU.releaseTags({ title: name, accuracy: 'low', seeders: 1, size: 0 }).map((x) => x.id);
  const bad = Object.entries(want).filter(([k, v]) => (k === 'tags' ? !v.every((x) => tags.includes(x)) : (p[k] ?? null) !== v));
  ok(`nyaa: ${name.slice(0, 70)}`, !bad.length, { bad: bad.map(([k]) => k), got: bad.map(([k]) => (k === 'tags' ? tags : p[k])) });
}
ok('nyaa: titleForms gives the title with and without its year', JSON.stringify(E.titleForms(E.parseFilename('Red River 2026 S01E23 The Dancer of Arzawa 1080p CR WEB-DL AAC2.0 H.264-VARYG (Multi-Subs)'))) === '["Red River","Red River 2026"]');
ok('nyaa: «86» pack matches any episode, not only 86', E.matchesEpisode(E.parseFilename(NY.find((x) => /\] 86 /.test(x[0]))[0]), 3));
const aoS2 = E.parseFilename('Aoashi S02E07 Notebook 1080p CR WEB-DL AAC2.0 H.264-VARYG (Aoashi 2nd Season, Multi-Subs)');
ok('nyaa: matchesEpisode keeps season 2 out of season 1, in for 2 or unknown', !E.matchesEpisode(aoS2, 7, 1) && E.matchesEpisode(aoS2, 7, 2) && E.matchesEpisode(aoS2, 7));
const jjk = E.parseFilename('[Anime Time] Jujutsu Kaisen (Season 1,2,3 & Fixed S03E05,S03E06 + Movie) [BD] [Dual Audio][1080p][HEVC 10bit x265][OPUS][Eng Sub] [Batch]');
ok('nyaa: a multi-season pack holds seasons 1–3, not 4', E.matchesEpisode(jjk, 5, 3) && E.matchesEpisode(jjk, 5, 1) && !E.matchesEpisode(jjk, 5, 4));
ok('nyaa: REPACK is a second version, REPACK2 a third, PROPER too', E.parseFilename('Aoashi S02E04 REPACK MULTi AD 1080p CR WEB-DL AAC2.0 x264-Tsundere-Raws (READNFO, VF, FRENCH, SUBFRENCH, VOSTFR, Aoashi Season 2)').version === 2 && E.parseFilename('Show S01E02 REPACK2 1080p WEB-DL x264-GRP').version === 3 && E.parseFilename('Show S01E02 PROPER 1080p WEB-DL x264-GRP').version === 2 && AU.releaseTags({ title: 'Show S01E02 REPACK 1080p WEB-DL x264-GRP', accuracy: 'low', seeders: 1, size: 0 }).some((x) => x.id === 'fixed'));
ok('nyaa: audio — MULTi is several tracks, Multi-Subs only subtitles, DUAL dual', E.parseFilename('Aoashi S02E06 Teach Me 1080p CR WEB-DL MULTi AAC2.0 H.264-VARYG (Aoashi 2nd Season, Multi-Audio, Multi-Subs)').audio === 'multi' && E.parseFilename('Aoashi S02E10 Collapse 1080p CR WEB-DL AAC2.0 H.264-VARYG (Aoashi 2nd Season, Multi-Subs)').audio === 'sub' && E.parseFilename('[Judas] Girls Band Cry (Season 01) [BD 1080p][HEVC x265 10bit][Multi-Subs] (Batch)').audio === 'sub' && E.parseFilename('Aoashi S02E06 Teach Me 1080p CR WEB-DL DUAL AAC2.0 H.264-VARYG (Aoashi 2nd Season, Dual-Audio, Multi-Subs)').audio === 'dual');
ok('nyaa: Judas absolute numbering read as written (S03E49 → season 3, episode 49)', (({ season, episode }) => season === 3 && episode === 49)(E.parseFilename('[Judas] Show S03E49 [1080p][HEVC x265 10bit][Multi-Subs]')));
ok('nyaa: Judas «(Season 01) … (Batch)» is a season-1 pack', (({ season, batch, episode }) => season === 1 && batch && episode === undefined)(E.parseFilename('[Judas] City The Animation (Season 01) [BD 1080p][HEVC x265 10bit][Dual-Audio][Multi-Subs] (Batch)')));
const R = (title, seeders = 10) => ({ title, seeders, size: 1, leechers: 0, provider: 'nyaa', accuracy: 'low', hash: title });
const C = { resolution: '1080', group: '', dub: 'any', require: '', avoid: '', subLangs: ['ar', 'en'] };
const dm = [R('DARK MACHINE THE ANIMATION S01E09 1080p CR WEB-DL AAC2.0 H.264-VARYG (DARK MACHINE: The Animation, Multi-Subs)')];
ok('pickFor: the group «VARYG» found at the end of a name', AU.pickFor(dm, 9, { ...C, group: 'VARYG' }) === dm[0]);
const op = [R('One Piece S01E1161 A Dangerous Deal Loki of the Underworld and Luffy 1080p CR WEB-DL DUAL AAC2.0 H.264-VARYG (Dual-Audio, Multi-Subs)'), R('One Piece S01E1163 I Want You to Praise Me-The Reunion of Robin and Saul 1080p CR WEB-DL DUAL AAC2.0 H.264-VARYG (Dual-Audio, Multi-Subs)')];
ok('pickFor: a 4-digit episode', AU.pickFor(op, 1163, C) === op[1] && AU.pickFor(op, 1162, C) === null);
const ao = [R('Aoashi S02E07 SUBFRENCH 1080p CR WEB-DL AAC2.0 x264-Tsundere-Raws (VOSTFR, Aoashi Season 2)', 500), R('Aoashi S02E07 Notebook 1080p CR WEB-DL AAC2.0 H.264-VARYG (Aoashi 2nd Season, Multi-Subs)', 20), R('[ToonsHub] Aoashi S02E07 1080p CR WEB-DL AAC2.0 H.264', 40)];
ok('pickFor: French-only subtitles last, multi-subs first for an Arabic reader', AU.pickFor(ao, 7, C) === ao[1], AU.pickFor(ao, 7, C)?.title);
ok('pickFor: for an English reader the better-seeded unlabelled release, still not the French one', AU.pickFor(ao, 7, { ...C, subLangs: ['en'] }) === ao[2], AU.pickFor(ao, 7, { ...C, subLangs: ['en'] })?.title);
ok('pickFor: a French reader gets VOSTFR', AU.pickFor(ao, 7, { ...C, subLangs: ['fr'] }) === ao[0]);
ok('pickFor: only a foreign one still picked rather than nothing', AU.pickFor([ao[0]], 7, C) === ao[0]);
ok('pickFor: season 1 asked → a season 2 release left out', AU.pickFor(ao, 7, { ...C, season: 1 }) === null && AU.pickFor(ao, 7, { ...C, season: 2 }) !== null);
ok('seasonOfShow: from the show\'s titles', AU.seasonOfShow({ title: 'Ao Ashi Season 2', titleEnglish: 'Aoashi Season 2', synonyms: [] }) === 2 && AU.seasonOfShow({ title: 'One Piece', synonyms: [] }) === undefined);
ok('subFit: VOSTFR 0, none 1, Multi-Subs 2 for an Arabic reader', AU.subFit(ao[0].title, ['ar', 'en']) === 0 && AU.subFit(ao[2].title, ['ar', 'en']) === 1 && AU.subFit(ao[1].title, ['ar', 'en']) === 2);

// (Real-episode test, 2026-12) Erai-raws' «[Multiple Subtitle]» and the other spellings are multi-subs, and say nothing of the audio.
for (const tag of ['[Multiple Subtitle]', '[Multiple Subtitles]', '(Multi-Sub)', '[MultiSub]', '[Multi Subs]', '(Multi-Subs)', '[Multi-Subtitles]']) {
  const nm = `[Erai-raws] Sintel - 09 [720p][HEVC][x265]${tag}.mkv`;
  ok(`multi-subs: ${tag} → subLanguages [multi], audio sub`, JSON.stringify(E.subLanguages(nm)) === '["multi"]' && E.audioOf(nm) === 'sub', [E.subLanguages(nm), E.audioOf(nm)]);
}
ok('multi-subs: «[Multiple Subtitle]» scores 2 for an Arabic reader', AU.subFit('[Erai-raws] Sintel - 09 [720p][HEVC][x265][Multiple Subtitle].mkv', ['ar', 'en']) === 2);
ok('multi-subs: «MULTi» alone is still several audio tracks', E.audioOf('Show S01E01 1080p MULTi WEB') === 'multi');

console.log(`${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
})();
