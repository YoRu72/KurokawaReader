// node tests/animefix.cjs: anime matching and tracking fixes, pure — no browser, no network (AniList, MyAnimeList and
//   the engine are stand-ins). A title ending in a number read as title and episode, not a range («Mob Psycho 100 - 05»);
//   «Season 2 - 01» / «Part 2 - 01» single episodes not batches, a remembered pick of one never covering another episode,
//   «prefer a batch» never taking one episode as the season; a sequel after a split cour numbered by its title's season
//   (its second part's «S2 - 13» its episode 1); each file of a batch tracked as its own episode; an episode watched
//   while the AniList sign-in has ended kept and sent after signing in again; a rewatch sent again; MyAnimeList's
//   sign-in kept when a renewal fails on the network or a 5xx, ended when MAL refuses the refresh token.
const esbuild = require('esbuild'); const path = require('node:path');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); } };
const src = path.join(__dirname, '..', 'src');
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

globalThis.window ??= globalThis; const listeners = {};
window.addEventListener = (k, f) => { (listeners[k] ??= []).push(f); }; window.removeEventListener = () => {};
window.dispatchEvent = (e) => { for (const f of listeners[e.type] ?? []) f(e); return true; };
globalThis.Event ??= class { constructor(type) { this.type = type; } };
{ const mem = new Map(); globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear(), key: () => null, get length() { return mem.size; } }; }
globalThis.sessionStorage ??= globalThis.localStorage;
const LOADERS = { '.ttf': 'file', '.woff2': 'file', '.png': 'file', '.svg': 'text', '.css': 'text', '.wasm': 'file' };
// (Stand-ins for the modules that reach out: each reads what the test sets on globalThis.__S.)
const S = globalThis.__S = {};
const STUBS = {
  anilist: `export const linked = () => __S.linked(); export const expired = () => __S.expired(); export const media = (id) => __S.media(id);
    export const save = (id, e) => __S.save(id, e); export const today = () => ({ year: 2026, month: 12, day: 16 }); export const flushPending = async () => {};
    export const isLater = (e) => !!(e && e.later); export const isAuth = (e) => !!(e && e.kind === 'auth');
    export const titlesOf = (a) => [a.titleRomaji, a.titleEnglish, a.title, ...(a.synonyms ?? [])].filter((x) => x && x.length > 3);`,
  http: `export const request = (...a) => __S.request(...a);`,
  engine: `export const getEngine = () => ({ onChange: () => () => {}, list: async () => [] }); export const onEngineChange = () => {};`,
  'ui/dom': `export const toast = () => {};`,
  i18n: `export const t = (k) => k; export const localDigits = (n) => String(n);`,
  settings: `export const getSettings = () => ({ animeTrackAfterWatch: true, malClientId: 'x' });`,
};
const stubPlugin = { name: 'stubs', setup(b) {
  b.onResolve({ filter: /^\.\.\/(anilist|http|engine|ui\/dom|i18n|settings)$/ }, (a) => (/[\\/]anime[\\/](progress|mal|epState)\.ts$/.test(a.importer) ? { path: a.path.slice(3), namespace: 'stub' } : undefined));
  b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'js' }));
} };
const load = async (contents, stub) => { const o = await esbuild.build({ stdin: { contents, resolveDir: src, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'error', loader: LOADERS, outdir: 'x', plugins: stub ? [stubPlugin] : [] }); const m = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports, require); return m.exports; };

(async () => {
const E = await load(`export * from './anime/anitomy'; export * from './anime/epIndex'; export { covers, isBatch } from './streams/batch'; export { batchHolds } from './anime/auto';`, false);

/* ---------- the parser: the names of the findings, and ordinary names that read as before ---------- */
const P = [
  // (a title ending in a number: the number is the title's)
  ['[Erai-raws] Mob Psycho 100 - 05 [1080p]', { title: 'Mob Psycho 100', episode: 5, episodeEnd: undefined, batch: false }],
  ['[SubsPlease] Zom 100 - 05 (1080p) [ABCD1234].mkv', { title: 'Zom 100', episode: 5, episodeEnd: undefined, batch: false }],
  ['[SubsPlease] Bungou Stray Dogs 4 - 05 (1080p).mkv', { title: 'Bungou Stray Dogs 4', episode: 5, episodeEnd: undefined, batch: false }],
  ['[SubsPlease] Mairimashita! Iruma-kun 3 - 05 (1080p).mkv', { title: 'Mairimashita! Iruma-kun 3', episode: 5, episodeEnd: undefined, batch: false }],
  ['[Lumen] Starlit Cafe 2 - 11v2 [1080p].mkv', { title: 'Starlit Cafe 2', episode: 11, version: 2, batch: false }],
  // («Season N» / «Part N» before the episode: one episode)
  ['[Erai-raws] Kimetsu no Yaiba Season 2 - 01 [1080p]', { season: 2, episode: 1, episodeEnd: undefined, batch: false }],
  ['[SubsPlease] Spy x Family Part 2 - 01 (1080p)', { episode: 1, episodeEnd: undefined, batch: false }],
  ['[SubsPlease] Ore dake Level Up na Ken Season 2 - Arise from the Shadow - 05 (1080p)', { season: 2, episode: 5, batch: false }],
  ['Starlit Cafe 2nd Season - 04 [1080p].mkv', { season: 2, episode: 4, batch: false }],
  // (ranges and packs as before)
  ['[Lumen] Starlit Cafe - 01-12 [1080p] [Batch]', { episode: 1, episodeEnd: 12, batch: true }],
  ['[Lumen] Starlit Cafe (01-12) [1080p]', { episode: 1, episodeEnd: 12, batch: true }],
  ['[Lumen] Starlit Cafe 01-12 [1080p]', { episode: 1, episodeEnd: 12, batch: true }],
  ['[Lumen] Starlit Cafe 01 - 12 [1080p]', { episode: 1, episodeEnd: 12, batch: true }],
  ['[Lumen] Starlit Cafe 1 - 12 [Batch]', { episode: 1, episodeEnd: 12, batch: true }],
  ['[Lumen] Starlit Cafe - 01~03 [1080p].mkv', { episode: 1, episodeEnd: 3 }],
  ['[Lumen] Starlit Cafe Season 2 [01-11] [Batch]', { season: 2, episode: 1, episodeEnd: 11, batch: true }],
  ['[Lumen] Starlit Cafe Season 2 [1080p]', { season: 2, episode: undefined, batch: true }],
  ['[Lumen] Starlit Cafe S2 Complete [1080p]', { season: 2, episode: undefined, batch: true }],
  ['[Lumen] Starlit Cafe Complete [1080p]', { batch: true }],
  ['[Lumen] Starlit Cafe - 05 [1080p].mkv', { title: 'Starlit Cafe', episode: 5, batch: false }],
  ['[Lumen] Starlit Cafe - 100 [1080p].mkv', { episode: 100, batch: false }],
  ['Starlit Cafe S2 - 25 [1080p].mkv', { season: 2, episode: 25, batch: false }],
  ['Starlit.Cafe.S01E04.1080p.WEB-DL.mkv', { season: 1, episode: 4, batch: false }],
  ['[Lumen] Starlit Cafe (2023-2026) [1080p]', { year: 2023, yearEnd: 2026, episode: undefined }],
];
for (const [name, want] of P) { const p = E.parseFilename(name); const bad = Object.entries(want).filter(([k, v]) => p[k] !== v); ok(`parse ${name}`, !bad.length, { got: p, bad }); }
// (the file map: a number-ending title's file is that show's episode, not a range)
const ZOM = { id: 1, titles: ['Zom 100: Bucket List of the Dead', 'Zom 100'], episodes: 12, season: 1 };
ok('mapFile: «Zom 100 - 05» → [5]', eq(E.mapFile('[SubsPlease] Zom 100 - 05 (1080p).mkv', ZOM).eps, [5]), E.mapFile('[SubsPlease] Zom 100 - 05 (1080p).mkv', ZOM));
const BSD = { id: 2, titles: ['Bungou Stray Dogs 4'], episodes: 13, season: 4 };
ok('mapFile: «Bungou Stray Dogs 4 - 05» → [5], not [4, 5]', eq(E.mapFile('[SubsPlease] Bungou Stray Dogs 4 - 05 (1080p).mkv', BSD).eps, [5]));

/* ---------- a remembered pick (streams/batch.ts), «prefer a batch» ---------- */
const pickCovers = (title, ep) => E.isBatch({ title }) && E.covers('anime:1', { title, batch: true }, 1, ep);
ok('pick: a single «Season 2 - 01» never covers episode 2', !pickCovers('[Erai-raws] Kimetsu no Yaiba Season 2 - 01 [1080p]', 2));
ok('pick: a single «Part 2 - 01» never covers episode 2', !pickCovers('[SubsPlease] Spy x Family Part 2 - 01 (1080p)', 2));
ok('pick: a range covers its episodes only', pickCovers('[Lumen] Starlit Cafe - 01-12 [1080p] [Batch]', 5) && !pickCovers('[Lumen] Starlit Cafe - 01-12 [1080p] [Batch]', 13));
ok('pick: a season pack covers any', pickCovers('[Lumen] Starlit Cafe Season 2 [1080p] [Batch]', 7));
const R = (title, type) => ({ title, type, hash: 'h', provider: 'x', size: 0, seeders: 1, leechers: 0, downloads: 0, accuracy: 'low' });
ok('batch: one «Season 2 - 01» episode is no batch for 1-11', !E.batchHolds(R('[Erai-raws] Kimetsu no Yaiba Season 2 - 01 [1080p]'), 1, 11));
ok('batch: one episode a provider calls a batch is not either', !E.batchHolds(R('[Erai-raws] Kimetsu no Yaiba Season 2 - 01 [1080p]', 'batch'), 1, 11));
ok('batch: «Season 2 [01-11] [Batch]» holds 1-11', E.batchHolds(R('[Lumen] Starlit Cafe Season 2 [01-11] [Batch]'), 1, 11));
ok('batch: «S2 Complete» holds 1-11', E.batchHolds(R('[Lumen] Starlit Cafe S2 Complete [1080p]'), 1, 11));
ok('batch: «01-06» does not hold 1-11', !E.batchHolds(R('[Lumen] Starlit Cafe - 01-06 [Batch]'), 1, 11));

/* ---------- each file of a batch its own episode ---------- */
const vid = (index, name, size = 100) => ({ index, path: `Pack/${name}`, size, done: 0, priority: 1 });
const files = Array.from({ length: 12 }, (_, i) => vid(i, `[Lumen] Starlit Cafe - ${String(i + 1).padStart(2, '0')} [1080p].mkv`));
const batchTask = { id: 'b', files: [...files, vid(12, '[Lumen] Starlit Cafe - NCOP1 [1080p].mkv')], meta: { anilistId: 1, batch: true } };
ok('file episode: a batch by names (file 4 → 5)', E.episodeOfFile(batchTask, 4) === 5);
ok('file episode: a batch\'s extra has none', E.episodeOfFile(batchTask, 12) === undefined);
ok('file episode: the kept map first', E.episodeOfFile({ ...batchTask, meta: { anilistId: 1, batch: true, fileEps: { 1: [5] } } }, 1) === 5);
ok('file episode: a multi-episode file its last', E.episodeOfFile({ ...batchTask, meta: { anilistId: 1, batch: true, fileEps: { 1: [5, 6] } } }, 1) === 6);
// (an older stream of a batch, kept as episode 1 with no batch flag: its other files by their names)
const oldStream = { id: 's', files, meta: { anilistId: 1, episode: 1, fileIdx: 0 } };
ok('file episode: an older stream — its own file the episode', E.episodeOfFile(oldStream, 0) === 1);
ok('file episode: an older stream — another file by its name', E.episodeOfFile(oldStream, 4) === 5);
ok('file episode: one episode\'s download its episode', E.episodeOfFile({ id: 'o', files: [vid(0, 'whatever.mkv')], meta: { anilistId: 1, episode: 7 } }, 0) === 7);
const SHOW = { id: 1, titles: ['Starlit Cafe'], episodes: 12, season: 1 };
ok('index: a streamed batch (batch: true) maps all 12 files', Object.values(E.taskFileEps({ ...batchTask, meta: { anilistId: 1, batch: true } }, SHOW)).filter((x) => x.length).length === 12);

/* ---------- a sequel after a split cour ---------- */
const ST = await load(`export { seasonInfo, showRefOf } from './anime/epState'; export { mapFile } from './anime/epIndex';`, true);
const shows = {
  10: { id: 10, title: 'SPY×FAMILY', titleEnglish: 'SPY x FAMILY', episodes: 12, synonyms: [], relations: [] },
  11: { id: 11, title: 'SPY×FAMILY Part 2', titleEnglish: 'SPY x FAMILY Part 2', episodes: 13, synonyms: [], relations: [{ relation: 'PREQUEL', id: 10, format: 'TV' }] },
  12: { id: 12, title: 'SPY×FAMILY Season 2', titleEnglish: 'SPY x FAMILY Season 2', episodes: 12, synonyms: [], relations: [{ relation: 'PREQUEL', id: 11, format: 'TV' }] },
  20: { id: 20, title: 'Mushoku Tensei: Isekai Ittara Honki Dasu', titleEnglish: 'Mushoku Tensei: Jobless Reincarnation', episodes: 11, synonyms: [], relations: [] },
  21: { id: 21, title: 'Mushoku Tensei: Isekai Ittara Honki Dasu Part 2', titleEnglish: 'Mushoku Tensei: Jobless Reincarnation Part 2', episodes: 12, synonyms: [], relations: [{ relation: 'PREQUEL', id: 20, format: 'TV' }] },
  22: { id: 22, title: 'Mushoku Tensei II: Isekai Ittara Honki Dasu', titleEnglish: 'Mushoku Tensei: Jobless Reincarnation Season 2', episodes: 12, synonyms: [], relations: [{ relation: 'PREQUEL', id: 21, format: 'TV' }] },
  23: { id: 23, title: 'Mushoku Tensei II: Isekai Ittara Honki Dasu Part 2', titleEnglish: 'Mushoku Tensei: Jobless Reincarnation Season 2 Part 2', episodes: 12, synonyms: [], relations: [{ relation: 'PREQUEL', id: 22, format: 'TV' }] },
  30: { id: 30, title: 'Starlit Cafe', episodes: 24, synonyms: [], relations: [] },
  31: { id: 31, title: 'Hoshizora Kissa Ni', titleEnglish: 'Starlit Cafe Next', episodes: 12, synonyms: [], relations: [{ relation: 'PREQUEL', id: 30, format: 'TV' }] },
};
S.media = async (id) => shows[id];
const ref = async (id) => { const a = shows[id]; await ST.seasonInfo(a); return ST.showRefOf(a, [a.titleEnglish, a.title].filter(Boolean)); };
const spy = await ref(12);
ok('split cour: Spy x Family Season 2 is season 2, numbers after 25', spy.season === 2 && spy.offset === 25, spy);
ok('split cour: «Spy x Family S2 - 01» → [1]', eq(ST.mapFile('[SubsPlease] Spy x Family S2 - 01 (1080p).mkv', spy).eps, [1]));
ok('split cour: absolute «Spy x Family - 26» → [1]', eq(ST.mapFile('[Lumen] Spy x Family - 26 (1080p).mkv', spy).eps, [1]));
const mt = await ref(23);
ok('split cour: Mushoku Tensei S2 Part 2 is season 2, its first part 12 before', mt.season === 2 && mt.part === 12, mt);
ok('split cour: «Mushoku Tensei S2 - 13» → [1]', eq(ST.mapFile('[SubsPlease] Mushoku Tensei S2 - 13 (1080p).mkv', mt).eps, [1]));
ok('split cour: «Mushoku Tensei S2 - 05» → [5]', eq(ST.mapFile('[SubsPlease] Mushoku Tensei S2 - 05 (1080p).mkv', mt).eps, [5]));
ok('split cour: a first season\'s file is still another season', ST.mapFile('[SubsPlease] Mushoku Tensei S1 - 05 (1080p).mkv', mt).wrong === true);
const plain = await ref(31);
ok('no season in the title: counted by prequels as before', plain.season === 2 && plain.offset === 24 && !plain.part, plain);

/* ---------- tracking: an ended AniList sign-in, a rewatch ---------- */
const PR = await load(`export { markWatched, flushWatched } from './anime/progress';`, true);
let tok = false, gone = null; const sent = [];
S.linked = () => tok; S.expired = () => gone; S.save = async (id, e) => { sent.push([id, e.progress, e.status]); return e; };
let entry = { status: 'CURRENT', progress: 6, score: 0 };
S.media = async (id) => ({ id, title: 'Show', episodes: 12, entry });
S.request = async () => { throw new Error('no MyAnimeList here'); };
const pending = () => JSON.parse(localStorage.getItem('kt.tmp.animeWatchPending') ?? '{}');
gone = { id: 9, name: 'me' };
await PR.markWatched(1, 7); await PR.markWatched(1, 8);
ok('ended sign-in: watched episodes kept, nothing sent', eq(Object.keys(pending()).sort(), ['1:7', '1:8']) && !sent.length, pending());
// (the sign-in refused while sending: kept too)
tok = true; gone = null; S.save = async () => { tok = false; gone = { id: 9 }; throw Object.assign(new Error('Invalid token'), { kind: 'auth' }); };
await PR.markWatched(1, 9);
ok('refused while sending: kept', !!pending()['1:9'], pending());
// (signed in again: sent, highest last, never lowered)
S.save = async (id, e) => { sent.push([id, e.progress, e.status]); entry = { ...entry, progress: e.progress }; return e; };
tok = true; gone = null; window.dispatchEvent(new Event('kt-al-account'));
await new Promise((r) => setTimeout(r, 50));
ok('signed in again: the kept episodes sent', sent.some((x) => x[1] === 9) && !Object.keys(pending()).length, { sent, p: pending() });
// (a rewatch: progress set back to 0 by hand, the episode watched again → sent again)
sent.length = 0; entry = { status: 'COMPLETED', progress: 12, score: 0 };
await PR.markWatched(2, 1); ok('watched once, the list ahead: nothing sent', !sent.length);
entry = { status: 'REPEATING', progress: 0, score: 0 };
await PR.markWatched(2, 1); ok('rewatch: sent again', eq(sent, [[2, 1, 'REPEATING']]), sent);
sent.length = 0; await PR.markWatched(2, 1); ok('rewatch: the list now there, not again', !sent.length, sent);

/* ---------- MyAnimeList: a renewal that fails on the network keeps the sign-in ---------- */
const MAL = await load(`export { malProgress, malLinked } from './anime/mal';`, true);
const tokSet = () => localStorage.setItem('kt.mal.token', JSON.stringify({ access: 'a', refresh: 'r', exp: 0, name: 'me' }));
const run = async (onToken) => {
  tokSet(); localStorage.removeItem('kt.tmp.malPending');
  S.request = async (url) => { if (/\/token$/.test(url)) return onToken(); return { status: 401, body: '{}', headers: {} }; };
  await MAL.malProgress(55, 3, 12); await new Promise((r) => setTimeout(r, 5));
  return { linked: MAL.malLinked(), pend: JSON.parse(localStorage.getItem('kt.tmp.malPending') ?? '{}') };
};
let r = await run(async () => { throw new Error('request failed'); });
ok('MAL: renewal cut off → still signed in, episode kept', r.linked && r.pend['55']?.ep === 3, r);
r = await run(async () => ({ status: 503, body: '', headers: {} }));
ok('MAL: renewal 503 → still signed in, episode kept', r.linked && r.pend['55']?.ep === 3, r);
r = await run(async () => ({ status: 400, body: '{"error":"invalid_grant"}', headers: {} }));
ok('MAL: refresh token refused → signed out', !r.linked, r);

console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e); process.exit(1); });
