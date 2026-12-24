// The anime library and the tracking behind it (0.28), on plain functions against a stand-in AniList kept in memory
// (no browser, no real list): episodes watched reach the list at once — 1/24, 2/24 —, the first one sets «watching»,
// the last one «completed», each kept before it is sent and sent again after an outage or a restart, never lowered;
// the library and the list made the same both ways (what is only there comes in, what is only here goes out, a change
// on one side wins, on both the higher progress and the newer status), nothing deleted there but what the user took
// out there himself; deleting files leaves a title in, and one taken out is not brought back by its files.
const path = require('node:path'); const esbuild = require('esbuild'); const src = path.join(__dirname, '..', 'src');
let passes = 0; let fails = 0;
const ok = (n, c, d) => { if (c) { passes++; console.log(`  ok  ${n}`); } else { fails++; console.log(`FAIL  ${n}${d === undefined ? '' : ` — ${JSON.stringify(d).slice(0, 400)}`}`); } };
const L_ = {}; globalThis.window = globalThis; globalThis.__ktRetryScale = 0.002;
window.addEventListener = (k, f) => { (L_[k] ??= []).push(f); }; window.removeEventListener = () => {}; window.dispatchEvent = (e) => { for (const f of L_[e.type] ?? []) f(e); return true; };
globalThis.CustomEvent ??= class { constructor(type, o) { this.type = type; this.detail = o?.detail; } };
globalThis.document = { visibilityState: 'visible', addEventListener: (k, f) => { (L_[`doc:${k}`] ??= []).push(f); }, documentElement: { classList: { contains: () => false } } };
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
const mem = new Map(); globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear(), key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
globalThis.sessionStorage = globalThis.localStorage;

// ---- the stand-in AniList
const S = globalThis.__S = { linked: true, down: false, uid: 1, list: new Map(), shows: new Map(), saves: [], removed: [], toasts: [], onSave: null, lib: null };
const show = (id, title, episodes) => S.shows.set(id, { id, title, episodes, format: 'TV', synonyms: [], genres: [], status: 'FINISHED' });
const later = () => Object.assign(new Error('offline'), { later: true });
S.media = async (id) => { if (S.down) throw later(); const a = S.shows.get(id); const e = S.list.get(id); return { ...a, ...(e ? { entry: { ...e } } : {}) }; };
S.save = async (id, e) => { if (S.onSave) await S.onSave(id, e); if (S.down) throw later(); S.saves.push([id, e.status, e.progress]); const x = { id: 900 + id, score: 0, ...S.list.get(id), ...e, updatedAt: Math.floor(Date.now() / 1000) }; S.list.set(id, x); return x; };
S.remove = async (entryId, id) => { if (S.down) throw later(); S.removed.push(id); S.list.delete(id); };
S.gql = async () => { if (S.down) throw later(); return { MediaListCollection: { lists: [{ entries: [...S.list].map(([id, e]) => ({ ...e, media: { id, episodes: S.shows.get(id)?.episodes, title: { userPreferred: S.shows.get(id)?.title }, coverImage: {} } })) }] } }; };
const STUBS = {
  anilist: `const S = globalThis.__S; export const linked = () => S.linked; export const expired = () => false; export const user = () => (S.linked ? { id: S.uid } : null); export const token = () => 'x';
    export const media = (id) => S.media(id); export const gql = (...a) => S.gql(...a); export const flushPending = async () => {}; export const today = () => ({ year: 2026, month: 12, day: 16 });
    const tell = async (id, e) => { const L = globalThis.__L; const a = S.shows.get(id); L.noteRemote({ id, name: a.title, eps: a.episodes, status: e.status, progress: e.progress, score: e.score, at: Date.now() }); };
    export const save = async (id, e) => { const x = await S.save(id, e); await tell(id, x); return x; }; export const remove = async (e, id) => { await S.remove(e, id); globalThis.__L.noteRemoved(id); };
    export const forgetMedia = () => {}; export const isLater = (e) => !!(e && e.later); export const isAuth = (e) => !!(e && e.auth);`,
  'ui/dom': `export const toast = (m) => { globalThis.__S.toasts.push(m); }; export const h = () => ({}); export const icon = () => ({}); export const openSheet = () => ({});`,
  i18n: `export const t = (k, v) => k + (v ? ':' + Object.values(v).join('|') : ''); export const localDigits = (n) => String(n);`,
  settings: `export const getSettings = () => ({ animeTrackAfterWatch: true, malClientId: '' }); export const updateSettings = () => {};`,
  engine: `export const getEngine = () => ({ onChange: () => () => {}, list: async () => [] }); export const onEngineChange = () => {};`,
};
const stubs = { name: 'stubs', setup(b) {
  b.onResolve({ filter: /^\.\.?\/(anilist|engine|ui\/dom|i18n|settings)$/ }, (a) => ({ path: a.path.replace(/^\.\.?\//, ''), namespace: 'stub' }));
  b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'js' }));
} };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 3000) => { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await wait(10); } return !!f(); };

(async () => {
  const o = await esbuild.build({ stdin: { contents: `import * as L from './anime/myLibrary'; globalThis.__L = L; export { L }; export * as Y from './anime/libSync'; export * as P from './anime/progress';`, resolveDir: src, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'error', loader: { '.ttf': 'file', '.woff2': 'file', '.png': 'file', '.svg': 'text', '.css': 'text', '.wasm': 'file' }, outdir: 'x', plugins: [stubs] });
  const m = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles.find((f) => f.path.endsWith('.js')).text)(m, m.exports, require); const { L, Y, P } = m.exports;
  show(1, 'Harbor Lights', 24); show(2, 'Paper Lanterns', 12); show(3, 'Moss Garden', 12); show(4, 'Ninth Platform', 13); show(5, 'Salt Wind', 3); show(6, 'Marble Fox', 12);
  const last = () => S.saves[S.saves.length - 1];

  // ---------- an episode finished
  let held; S.onSave = () => new Promise((r) => { held = r; });
  P.markWatched(1, 1, 'Harbor Lights');
  ok('episode 1 finished: 1 in the app at once, before AniList has answered', L.entry(1)?.progress === 1 && L.entry(1).status === 'CURRENT', L.entry(1));
  ok('…and kept to be sent before it is sent (the app may be closed now)', /"ep":1/.test(localStorage.getItem('kt.tmp.animeWatchPending') ?? ''));
  await until(() => held); S.onSave = null; held(); await until(() => S.saves.length === 1);
  ok('…sent at once: watching, 1', JSON.stringify(last()) === JSON.stringify([1, 'CURRENT', 1]), S.saves);
  await until(() => S.toasts.some((x) => /1\/24/.test(x))); ok('…and said «1/24»', S.toasts.some((x) => /1\/24/.test(x)), S.toasts);
  await until(() => localStorage.getItem('kt.tmp.animeWatchPending') === '{}'); ok('…nothing left waiting', localStorage.getItem('kt.tmp.animeWatchPending') === '{}', localStorage.getItem('kt.tmp.animeWatchPending'));
  P.markWatched(1, 2, 'Harbor Lights'); P.markWatched(1, 3, 'Harbor Lights'); await until(() => S.list.get(1).progress === 3);
  ok('two finished one after the other: 3, never back to 2', S.list.get(1).progress === 3 && L.entry(1).progress === 3, S.saves);
  P.markWatched(1, 2, 'Harbor Lights'); await wait(60); ok('an earlier one again: never lowered', S.list.get(1).progress === 3);
  S.list.set(4, { id: 904, status: 'PAUSED', progress: 4, score: 0, updatedAt: 1 }); P.markWatched(4, 5, 'Ninth Platform'); await until(() => S.list.get(4).progress === 5);
  ok('a title on hold watched again: watching', S.list.get(4).status === 'CURRENT', S.list.get(4));
  S.list.set(5, { id: 905, status: 'CURRENT', progress: 2, score: 0, updatedAt: 1 }); P.markWatched(5, 3, 'Salt Wind'); await until(() => S.list.get(5).progress === 3);
  ok('the last episode: completed, with the day', S.list.get(5).status === 'COMPLETED' && S.list.get(5).completedAt?.year === 2026 && L.entry(5).status === 'COMPLETED', S.list.get(5));
  // out of reach: kept, then sent by itself
  S.down = true; const n0 = S.saves.length; P.markWatched(1, 4, 'Harbor Lights'); await wait(30);
  ok('AniList out of reach: 4 in the app, waiting', L.entry(1).progress === 4 && S.saves.length === n0 && /"ep":4/.test(localStorage.getItem('kt.tmp.animeWatchPending')));
  S.down = false; await until(() => S.list.get(1).progress === 4); ok('…sent by itself once it answers (no «online» event needed)', S.list.get(1).progress === 4, S.saves);

  // ---------- the two lists made the same
  S.list.set(2, { id: 902, status: 'PLANNING', progress: 0, score: 0, updatedAt: 1 });
  L.add({ id: 3, name: 'Moss Garden' }); await Y.sync();
  ok('a title only on the list comes into the library, with its status', L.entry(2)?.status === 'PLANNING' && L.entry(2).eps === 12, L.entry(2));
  ok('one put in here goes on the list', S.list.get(3)?.status === 'PLANNING', S.saves);
  S.list.set(2, { ...S.list.get(2), status: 'CURRENT', progress: 6, updatedAt: Math.floor(Date.now() / 1000) }); await Y.sync();
  ok('progress made elsewhere comes in', L.entry(2).progress === 6 && L.entry(2).status === 'CURRENT', L.entry(2));
  L.change(2, { status: 'PAUSED' }); await Y.sync(); ok('a status changed here goes out', S.list.get(2).status === 'PAUSED' && S.list.get(2).progress === 6, S.list.get(2));
  S.down = true; L.change(3, { status: 'CURRENT', progress: 5 }); await Y.push(3); ok('changed offline: waiting', L.unsent() === 1, L.unsent());
  S.down = false; S.list.set(3, { ...S.list.get(3), status: 'CURRENT', progress: 7, updatedAt: 5 }); await until(() => L.unsent() === 0); await Y.sync();
  ok('changed on both sides: the higher progress kept on both', L.entry(3).progress === 7 && S.list.get(3).progress === 7, [L.entry(3), S.list.get(3)]);
  S.list.delete(3); await Y.sync(); ok('gone from the list there: stays here, and is not put back there', !!L.entry(3) && !S.list.has(3));

  // ---------- taken out, and the files
  L.take(2, false); await Y.sync(); ok('taken out here only: still on the list, not brought back', !L.entry(2) && S.list.has(2) && !S.removed.length);
  L.noteFiles([{ id: 2, name: 'Paper Lanterns' }]); ok('…nor by files of it on the device', !L.entry(2));
  L.add({ id: 2, name: 'Paper Lanterns' }); await Y.push(2); ok('put back: with the progress the list has', L.entry(2)?.progress === 6 && S.list.get(2).progress === 6, L.entry(2));
  S.down = true; L.take(1, true); await Y.push(1); S.down = false; await until(() => S.removed.includes(1)); ok('taken out of both, offline: deleted there once it can be reached', S.removed.join() === '1' && !S.list.has(1) && !L.entry(1), S.removed);
  L.noteFiles([{ id: 6, name: 'Marble Fox' }]); await Y.sync(); ok('a title whose files are here is in the library, and not written to the list by itself', L.inLibrary(6) && !S.list.has(6));

  // (The list as AniList gives it can lag behind its entries: a title missing from it is asked for by itself first.)
  S.list.set(3, { id: 903, status: 'CURRENT', progress: 9, score: 80, updatedAt: 9 }); const gq = S.gql; S.gql = async () => { const d = await gq(); d.MediaListCollection.lists[0].entries = d.MediaListCollection.lists[0].entries.filter((x) => x.media.id !== 3); return d; };
  L.add({ id: 3, name: 'Moss Garden' }); L.change(3, { status: 'CURRENT', progress: 8 }); await Y.sync(); S.gql = gq;
  ok('missing from the list read but there: nothing higher written over, its score kept', S.list.get(3).progress === 9 && S.list.get(3).score === 80, S.list.get(3));

  // (An episode watched while the whole list is on its way: the list read is older than it.)
  S.list.set(4, { ...S.list.get(4), progress: 5 }); await Y.sync(); let go; const gq2 = S.gql; S.gql = async () => { const d = await gq2(); await new Promise((r) => { go = r; }); return d; };
  const sy = Y.sync(); await until(() => go); await P.markWatched(4, 6, 'Ninth Platform'); S.gql = gq2; go(); await sy;
  ok('watched while the list was being read: not set back', L.entry(4).progress === 6 && S.list.get(4).progress === 6, L.entry(4));
  // («Completed» from a card that does not know how many episodes there are.)
  show(7, 'Glass Orchard', 10); L.add({ id: 7, name: 'Glass Orchard' }, 'COMPLETED'); await Y.push(7); ok('«Completed» chosen: all its episodes', S.list.get(7).progress === 10 && L.entry(7).progress === 10, S.list.get(7));
  show(8, 'Tin Harbour', 12); S.list.set(8, { id: 908, status: 'CURRENT', progress: 2, score: 0, updatedAt: 9 }); await Y.sync(); L.change(8, { status: 'COMPLETED' }); await Y.sync(); ok('…the same for one on the list', S.list.get(8).status === 'COMPLETED' && S.list.get(8).progress === 12, S.list.get(8));
  // (Removed from both, the Undo still on the screen: a sync that runs meanwhile deletes nothing.)
  L.held.add(8); const was8 = L.take(8, true); await Y.sync(); ok('to be deleted there, the Undo still offered: a sync waits for it', S.list.has(8)); L.held.delete(8); L.restore(was8); await Y.sync(); ok('…undone: on both', S.list.has(8) && L.entry(8)?.progress === 12);

  // ---------- MyAnimeList alone
  S.linked = false; localStorage.setItem('kt.mal.token', JSON.stringify({ access: 'x', refresh: 'y', at: Date.now(), expiresIn: 1e9 })); S.down = true; await P.markWatched(6, 1, 'Marble Fox');
  ok('MyAnimeList alone, out of reach: the episode waits', /"6:1"/.test(localStorage.getItem('kt.tmp.animeWatchPending')), localStorage.getItem('kt.tmp.animeWatchPending'));
  S.down = false; await until(() => localStorage.getItem('kt.tmp.animeWatchPending') === '{}'); ok('…and is sent by itself', localStorage.getItem('kt.tmp.animeWatchPending') === '{}'); localStorage.removeItem('kt.mal.token'); L.take(6, false); S.linked = true;

  // ---------- another account, and none
  S.list.set(6, { id: 906, status: 'CURRENT', progress: 3, score: 0, updatedAt: 9 }); await Y.sync();
  S.uid = 2; S.list = new Map(); await Y.sync(); ok('another account: what came from the first one\'s list goes with it, the user\'s own titles stay, not written to it by themselves', !L.entry(6) && L.entry(5)?.progress === 3 && S.list.size === 0, [...S.list.keys()]);
  S.linked = false; L.add({ id: 1, name: 'Harbor Lights', eps: 24 }); P.markWatched(1, 1, 'Harbor Lights'); ok('no account: the library counts on its own', L.entry(1).progress === 1 && L.entry(1).status === 'CURRENT', L.entry(1));
  show(9, 'Short Rain', 1); P.markWatched(9, 1, 'Short Rain'); await until(() => L.entry(9)?.status === 'COMPLETED'); ok('…and its last episode completes it, though the player did not know how many there are', L.entry(9)?.status === 'COMPLETED', L.entry(9));
  console.log(`\n${passes} ok, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
