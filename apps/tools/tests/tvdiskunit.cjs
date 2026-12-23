// Films and series on the disk, the parts without a screen (src/tv/diskName.ts, nfo.ts, diskVersions.ts, disk.ts): what
// a name and its folders say, a .nfo's ids, several versions put in order, a pretend disk scanned (the downloads folder
// and a chosen one), matched by a .nfo, by an id in a name, by the catalogue (a stand-in), a second scan that asks for
// nothing again, and the corrections by hand. Everything here is made up; nothing real is read or asked.
const path = require('node:path'); const esb = require('esbuild'); const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const eq = (what, got, want) => { const a = JSON.stringify(got), b = JSON.stringify(want); const ok = a === b; console.log(ok ? 'ok  ' : 'FAIL', what, ok ? '' : `\n     got  ${a}\n     want ${b}`); if (!ok) fails++; };
const STUBS = {
  settings: `const s = globalThis.__settings; export const getSettings = () => s; export const updateSettings = (p) => Object.assign(s, p);`,
  engine: `export const getEngine = () => ({ list: async () => globalThis.__tasks });`, native: `export const ktPlugin = () => null;`,
  db: `const m = globalThis.__db; export const db = { getMeta: async (k) => m[k] && JSON.parse(m[k]), setMeta: async (k, v) => { m[k] = JSON.stringify(v); } };`,
  'anime/library': `export const list = async (d) => { globalThis.__listed.push(d); const e = globalThis.__fs(d); if (!e) throw new Error('gone'); return e; };`,
  'player/files': `export const readLocal = async (p) => { globalThis.__read.push(p); return new TextEncoder().encode(globalThis.__disk[p].text || ''); };`,
  'tv/cinemeta': `export const meta = async (type, id) => { globalThis.__asked.push('meta ' + type + ' ' + id); return { id, type, name: 'Named ' + id, poster: 'p.jpg', releaseInfo: '2020', genres: [] }; };`,
  'tv/tmdb': `export const tmdbKey = () => '';`,
  'meta/match': `export const matchRelease = async (r) => { globalThis.__asked.push('search ' + r.title + (r.year ? ' ' + r.year : '')); return globalThis.__find(r); };`,
};
let viewOnly = () => undefined;
const plugin = { name: 'stubs', setup(b) {
  b.onResolve({ filter: /^\.\.?\// }, (a) => { const rel = path.relative(SRC, path.resolve(a.resolveDir, a.path)).replace(/\\/g, '/').replace(/\.ts$/, ''); if (STUBS[rel] === undefined && viewOnly(rel)) STUBS[rel] = viewOnly(rel); return STUBS[rel] !== undefined ? { path: rel, namespace: 'stub' } : undefined; });
  b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'js' }));
} };
const load = async (entry) => { const out = await esb.build({ entryPoints: [path.join(SRC, entry)], bundle: true, write: false, format: 'cjs', platform: 'node', plugins: [plugin], logLevel: 'error' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
const mem = {}; globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
globalThis.window = { dispatchEvent: () => true, kurokawaTools: { listDir: () => null, defaultDir: async () => '/dl' } }; globalThis.CustomEvent = class { constructor(t) { this.type = t; } };
(async () => {
  const N = await load('tv/diskName.ts'); const r = (p, root = 'Media') => { const x = N.readName(p.split('/'), root, 2026); return [x.title, x.year ?? null, x.episode === undefined ? null : `S${x.season}E${x.episode}${x.episodeEnd ? `-${x.episodeEnd}` : ''}`]; };
  eq('a film by its scene name', r('Paper.Comets.2021.2160p.WEB-DL.DV.HDR10.H.265-GRP.mkv'), ['Paper Comets', 2021, null]);
  eq('a film whose name holds a year to come', r('Harbor Runner 2049 2017 1080p BluRay.mkv'), ['Harbor Runner 2049', 2017, null]);
  eq('a film whose name holds a past year', r('Amber Girl 1984 (2020).mkv'), ['Amber Girl 1984', 2020, null]);
  eq('a film named by a year', r('1917 (2019) 1080p.mkv'), ['1917', 2019, null]);
  eq('a scrambled file in a clear folder', r('Glass Harbor (2020)/grp-glhbr1080.mkv'), ['Glass Harbor', 2020, null]);
  eq('an episode by its scene name', r('Quiet.Signals.S02E05.1080p.WEB.mkv'), ['Quiet Signals', null, 'S2E5']);
  eq('a double episode', r('Quiet Signals S01E01E02 720p.mkv'), ['Quiet Signals', null, 'S1E1-2']);
  eq('1x02', r('Quiet Signals 1x02 Tomorrow.avi'), ['Quiet Signals', null, 'S1E2']);
  eq('a number in a season folder', r('Lantern Bay (2022)/Season 2/05 - High Tide.mkv'), ['Lantern Bay', 2022, 'S2E5']);
  eq('only the episode mark in the name', r('Lantern Bay/S01/S01E03.mkv'), ['Lantern Bay', null, 'S1E3']);
  eq('the specials folder', r('Lantern Bay/Specials/01 - Making of.mkv'), ['Lantern Bay', null, 'S0E1']);
  eq('the show folder is the chosen one', r('S01E04.mkv', 'Lantern Bay'), ['Lantern Bay', null, 'S1E4']);
  eq('a show with its season in its folder', r('Salt Road S03 1080p/Salt.Road.S03E01.mkv'), ['Salt Road', null, 'S3E1']);
  eq('an Arabic season folder', r('طريق الملح/الموسم 2/03.mkv'), ['طريق الملح', null, 'S2E3']);
  eq('a disc of a film', [N.readName(['Copper Sky (1998) CD2.avi'], '', 2026)].map((x) => [x.title, x.year, x.part])[0], ['Copper Sky', 1998, 2]);
  eq('ids in names', [N.idsIn('Film (2020) {imdb-tt1234567}'), N.idsIn('Show [tmdbid-603]'), N.readName(['Film {tmdb-77} (2020).mkv'], '', 2026).title], [{ imdb: 'tt1234567' }, { tmdb: 603 }, 'Film']);
  eq('a fansub is left to the anime library', [N.readName(['[Group] Some Show - 05 [1080p].mkv'], '', 2026).fansub, N.readName(['[Tag] Film.2020.1080p.mkv'], '', 2026).fansub], [true, false]);
  eq('extras are not films', [['Film', 'Featurettes', 'a.mkv'], ['Film', 'film-trailer.mkv'], ['sample.mkv'], ['Film', 'Film.mkv']].map(N.isExtra), [true, true, true, false]);

  const { parseNfo } = await load('tv/nfo.ts');
  eq('a film .nfo', parseNfo('<movie><title>Glass &amp; Harbor</title><year>2020</year><uniqueid type="tmdb" default="true">601</uniqueid><uniqueid type="imdb">tt1000200</uniqueid><set><name>x</name><id>tt9999999</id></set></movie>'), { of: 'movie', imdb: 'tt1000200', tmdb: 601, title: 'Glass & Harbor', year: 2020 });
  eq('a show .nfo with an old <id>', parseNfo('<tvshow><title>Lantern Bay</title><id>tt1000100</id><premiered>2022-05-01</premiered><actor><name>A</name><tmdbid>5</tmdbid></actor></tvshow>'), { of: 'tvshow', imdb: 'tt1000100', title: 'Lantern Bay', year: 2022 });
  eq("an episode's .nfo: its place, never its own id as the show's", parseNfo('<episodedetails><title>x</title><season>2</season><episode>5</episode><uniqueid type="imdb">tt7777777</uniqueid></episodedetails>'), { of: 'episode', season: 2, episode: 5 });
  eq('a pasted link', parseNfo('https://www.imdb.com/title/tt1000200/\n'), { of: 'link', imdb: 'tt1000200' }); eq('nothing in it', parseNfo('release notes, thanks to all'), null);

  const V = await load('tv/diskVersions.ts'); const v = (name, gb) => ({ name, path: `/m/${name}`, size: gb * 1e9 });
  eq('versions: the picture, then the disc copy, then the size', V.sortVersions([v('F.2020.720p.WEB-DL.mkv', 2), v('F.2020.1080p.WEB-DL.mkv', 4), v('F.2020.1080p.BluRay.Remux.mkv', 30), v('F.2020.2160p.WEB-DL.DV.mkv', 18), v('F.2020.1080p.WEB-DL.big.mkv', 9), v('F.mkv', 50)]).map((x) => x.name), ['F.2020.2160p.WEB-DL.DV.mkv', 'F.2020.1080p.BluRay.Remux.mkv', 'F.2020.1080p.WEB-DL.big.mkv', 'F.2020.1080p.WEB-DL.mkv', 'F.2020.720p.WEB-DL.mkv', 'F.mkv']);
  eq('what a version is', [V.factsOf(v('F.2020.Extended.2160p.HDR10.BluRay.mkv', 1))].map((x) => [x.label, x.hdr, x.source, x.cut])[0], ['4K', 'HDR10', 'BluRay', 'extended']);

  // ---- a pretend disk
  const G = 1e9; const disk = {}; const put = (p, size = G, text) => { disk[p] = { size, text, mtime: 1000 }; };
  put('/media/Films/Glass Harbor (2020)/gh.2160p.HDR10.WEB-DL.mkv', 18 * G); put('/media/Films/Glass Harbor (2020)/gh.1080p.WEB-DL.mkv', 4 * G); put('/media/Films/Glass Harbor (2020)/movie.nfo', 90, '<movie><title>Glass Harbor</title><uniqueid type="imdb">tt1000200</uniqueid></movie>');
  put('/media/Films/Paper.Comets.2021.1080p.mkv'); put('/media/Films/Paper.Comets.2021.1080p.en.srt', 40); put('/media/Films/Home birthday.mp4'); put('/media/Films/tiny.mp4', 1000); put('/media/Films/Night {imdb-tt1000703} (2019)/n.mkv'); put('/media/Films/Night {imdb-tt1000703} (2019)/Subs/2_English.srt', 40);
  for (const e of [1, 2, 3]) put(`/media/TV/Lantern Bay/Season 1/Lantern.Bay.S01E0${e}.1080p.mkv`); put('/media/TV/Lantern Bay/Season 1/Lantern.Bay.S01E02.720p.mkv'); put('/media/TV/Lantern Bay/tvshow.nfo', 90, '<tvshow><title>Lantern Bay</title><uniqueid type="imdb">tt1000100</uniqueid></tvshow>');
  put('/dl/Copper.Sky.2024.1080p/Copper.Sky.2024.1080p.mkv'); put('/dl/Half.Done.2024/Half.Done.2024.mkv'); put('/dl/[Group] Show - 01 [1080p].mkv');
  globalThis.__disk = disk; globalThis.__fs = (d) => { const kids = new Map(); for (const [p, f] of Object.entries(disk)) if (p.startsWith(`${d}/`)) { const [first, ...rest] = p.slice(d.length + 1).split('/'); kids.set(first, rest.length ? { name: first, path: `${d}/${first}`, dir: true, size: 0, mtime: 0 } : { name: first, path: p, dir: false, size: f.size, mtime: f.mtime }); } return kids.size ? [...kids.values()] : null; };
  globalThis.__settings = { tvDiskDirs: ['/media', '/media/TV'], addons: [] }; globalThis.__db = {}; globalThis.__listed = []; globalThis.__read = []; globalThis.__asked = [];
  globalThis.__tasks = [{ id: 'a', name: 'Copper.Sky.2024.1080p', dir: '/dl', state: 'done', files: [], meta: { imdbId: 'tt1000705' } }, { id: 'b', name: 'Half.Done.2024', dir: '/dl', state: 'active', files: [], meta: { imdbId: 'tt1000799' } }];
  globalThis.__find = (r) => (r.title === 'Paper Comets' ? { kind: 'movie', title: 'Paper Comets', titles: [], year: 2021, cover: 'c.jpg', ids: { imdb: 'tt1000701' } } : null);
  const D = await load('tv/disk.ts'); const steps = []; await D.scan((s) => steps.push(s.at));
  const all = await D.titles(); const by = (id) => all.find((x) => x.match?.id === id);
  eq('found and matched', all.map((x) => [x.match?.id ?? null, x.match?.by ?? null, x.type, x.files.length]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))), [['tt1000703', 'name', 'movie', 1], ['tt1000200', 'nfo', 'movie', 2], ['tt1000701', 'search', 'movie', 1], ['tt1000705', 'task', 'movie', 1], ['tt1000100', 'nfo', 'series', 4], [null, null, 'movie', 1]].sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
  eq('a folder inside another is read once', globalThis.__listed.filter((x) => x === '/media/TV').length, 1);
  eq('each .nfo read once', globalThis.__read.length, 2);
  eq('the subtitles of a lone film, whatever their name', by('tt1000703').files[0].subs, ['/media/Films/Night {imdb-tt1000703} (2019)/Subs/2_English.srt']);
  eq('beside other films only its own', by('tt1000701').files[0].subs, ['/media/Films/Paper.Comets.2021.1080p.en.srt']);
  const eps = D.byEpisode(by('tt1000100').files); eq('episodes, each with its versions the best first', [[...eps.keys()].sort(), eps.get('1:2').map((f) => f.name)], [['1:1', '1:2', '1:3'], ['Lantern.Bay.S01E02.1080p.mkv', 'Lantern.Bay.S01E02.720p.mkv']]);
  eq('a page is not given the files of a download in the list', [(await D.filesOf('tt1000705')).length, (await D.filesOf('tt1000705', globalThis.__tasks)).length], [1, 0]);
  const before = globalThis.__asked.length; await D.scan(); eq('a second look asks the catalogue nothing again, and reads no .nfo again', [globalThis.__asked.length - before, globalThis.__read.length], [0, 2]);
  const lost = all.find((x) => !x.match); const undo = await D.setTitle(lost.keys, { id: 'tt1000999', type: 'movie', name: 'Birthday' }); eq('put right by hand', (await D.titles()).find((x) => x.match?.id === 'tt1000999')?.files.length, 1);
  await undo(); eq('undone', (await D.titles()).some((x) => x.match?.id === 'tt1000999'), false);
  await D.setTitle(lost.keys, 'out'); eq('left out, then brought back', [(await D.titles()).length, await D.outCount()], [5, 1]); await D.bringBack(); eq('brought back', (await D.titles()).length, 6);
  const odd = eps.get('1:3')[0]; await D.setFile(odd.path, { season: 2, episode: 7 }); eq('one file at another place', [...D.byEpisode((await D.titles()).find((x) => x.match?.id === 'tt1000100').files).keys()].sort(), ['1:1', '1:2', '2:7']);
  await D.setFile(odd.path, { match: { id: 'tt1000200', type: 'movie', name: 'Glass Harbor' } }); eq('one file on another page', (await D.filesOf('tt1000200')).length, 3);
  const vs = D.versionsOf(by('tt1000200').files); D.rememberVersion('tt1000200', vs[1]); eq('the version played last is offered first', [vs[0].name, D.preferred('tt1000200', vs).name], ['gh.2160p.HDR10.WEB-DL.mkv', 'gh.1080p.WEB-DL.mkv']);
  delete disk['/media/Films/Paper.Comets.2021.1080p.mkv']; await D.scan(); eq('a file gone is gone from the list', (await D.titles()).some((x) => x.match?.id === 'tt1000701'), false);
  // ---- «Watch» (views/tvDisk.ts): what is on the disk is played, the next version when the best is gone, and false — so
  // that it is streamed — when none is left; a file tapped by hand that is gone is said.
  const VIEW = new Set(['views/tvDisk', 'tv/disk', 'tv/diskVersions', 'tv/diskName', 'tv/nfo', 'streams/score']); const said = []; globalThis.__said = said;
  Object.assign(STUBS, { 'views/player': `export const openPlayer = async (u, n, o) => { globalThis.__said.push('play ' + u + ' ' + (o.playlist || []).length); };`, 'downloads/net': `export const existing = async (ps) => ps.map((p) => !!globalThis.__disk[p]);`, 'ui/dom': `module.exports = { toast: (x) => { globalThis.__said.push('toast ' + x); } };`, i18n: `module.exports = { t: (k) => k, localDigits: String, formatBytes: String };`,
    'player/files': `${STUBS['player/files']} export const localFileUrl = async (p) => 'file:' + p; export const addFetchedSiblings = () => {};` }); viewOnly = (rel) => (VIEW.has(rel) || rel.startsWith('streams/') ? undefined : 'module.exports = {};');
  const W = await load('views/tvDisk.ts'); const film = { id: 'tt1000200', type: 'movie', name: 'Glass Harbor' }; const dir = '/media/Films/Glass Harbor (2020)/'; const best = 'gh.1080p.WEB-DL.mkv', other = 'gh.2160p.HDR10.WEB-DL.mkv';
  eq('«Watch» plays the copy on the disk', [await W.playIfHere(film), said.splice(0)], [true, [`play file:${dir}${best} 1`]]);
  delete disk[dir + best]; eq('the best version gone: the next one, without a word', [await W.playIfHere(film), said.splice(0)], [true, [`play file:${dir}${other} 1`]]);
  delete disk[dir + other]; delete disk[odd.path]; eq('none left: false, so it is streamed', [await W.playIfHere(film), said.splice(0)], [false, []]);
  eq('a gone file tapped by hand is said', [await W.playDisk(film, { path: dir + other, name: other, size: 1, mtime: 1, key: 'x', title: 'x' }, []), said.splice(0)], [false, ['toast dskGone']]);

  // ---- a page left while it reads, a second caller, folders chosen meanwhile, a file gone since, a very full folder
  const n0 = globalThis.__listed.length; const a = [], b = []; const one = D.scan((s) => a.push(s.at)), two = D.scan((s) => b.push(s.at)); await one; await two; eq('two at once read the folders once, and both hear how far it is', [globalThis.__listed.slice(n0).filter((x) => x === '/media').length, a.length > 0 && b.length === a.length], [1, true]);
  put('/more/Amber.Coast.2019.1080p.mkv'); let added = false; await D.scan(() => { if (!added) { added = true; D.addDir('/more'); } }); eq('a folder chosen while it reads is read too', (await D.titles()).some((x) => x.title === 'Amber Coast'), true);
  const g = (await D.titles()).find((x) => x.title === 'Amber Coast'); await D.forget(g.files.map((f) => f.path)); eq('a file found gone is not offered again', (await D.titles()).some((x) => x.title === 'Amber Coast'), false);
  const full = Array.from({ length: 9000 }, (_, i) => [`Film.${i}.2020.mkv`, `Film.${i}.2020.en.srt`]).flat().map((n) => ({ name: n, path: `/f/${n}`, dir: false, size: n.endsWith('mkv') ? G : 40, mtime: 1 }));
  const t0 = Date.now(); const got = full.filter((x) => x.name.endsWith('.mkv')).map((x) => D.subsBeside(x, full)); eq('18,000 files in one folder: each film its own subtitle, at once', [got.every((x, i) => x.length === 1 && x[0] === `/f/Film.${i}.2020.en.srt`), Date.now() - t0 < 1500], [true, true]);
  console.log(fails ? `${fails} failed` : 'all good'); process.exit(fails ? 1 : 0);
})();
