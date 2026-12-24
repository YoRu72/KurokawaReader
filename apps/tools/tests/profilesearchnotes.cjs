// Search histories (src/ui/searchHistory.ts) and episode notes (src/anime/notes.ts) per profile, in node with a storage
// and a database made here:
//   · migration: what was searched and noted before the change stays with profile 1 (no key moved, nothing lost);
//   · isolation: two profiles never see each other's searches or notes, and each keeps its own;
//   · a profile deleted takes its searches with it; a profile's export carries its searches;
//   · backup.ts: an old backup (one history, no profiles) restores to profile 1; a new one restores each profile's own.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 400)); if (c) passes++; else fails++; };
class Mem { constructor() { this.m = new Map(); } get length() { return this.m.size; } key(i) { return [...this.m.keys()][i] ?? null; } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } clear() { this.m.clear(); } }
// (The database's «meta» store as a map, the page's other modules as small stand-ins: no DOM, no network.)
const STUBS = {
  '../db': 'export const uid = () => Math.random().toString(36).slice(2); export const db = { getMeta: async (k) => globalThis.__meta.get(k), setMeta: async (k, v) => { globalThis.__meta.set(k, JSON.parse(JSON.stringify(v))); }, deleteMeta: async (k) => { globalThis.__meta.delete(k); } }; export const STAMPED = /(?!)/; export const openMeta = async () => { throw new Error("no IndexedDB in tests"); };',
  '../anilist': 'export const gql = async () => { throw new Error("no network in tests"); }; export const user = () => null;',
  './dom': 'export const h = () => null; export const icon = () => null;',
  '../i18n': 'export const t = (k) => k; export const localDigits = (n) => String(n);',
  './native': 'export const saveText = async () => null;',
};
// (Stood in for only where these modules import them: the rest of the app keeps the real ones.)
const ONLY = { './native': 'backup.ts', './dom': 'searchHistory.ts', '../i18n': 'searchHistory.ts' };
const load = async (f) => {
  const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent',
    plugins: [{ name: 'stub', setup(b) { /* (The library's part of a backup has a test of its own: mangastore.cjs.) */ b.onResolve({ filter: /^\.\/(?:backupStream|saveFile)$/ }, (x) => ({ path: x.path, external: true })); b.onResolve({ filter: /^\.\.?\/(db|anilist|dom|i18n|native)$/ }, (a) => (STUBS[a.path] !== undefined && (!ONLY[a.path] || a.importer.endsWith(ONLY[a.path])) ? { path: a.path, namespace: 'stub' } : undefined)); b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path] })); } }] });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports;
};
const fresh = () => { globalThis.localStorage = new Mem(); globalThis.sessionStorage = new Mem(); globalThis.__meta = new Map(); };

(async () => {
  // ---------- migration: an install from before the change (one history per search, notes under their old keys)
  fresh();
  localStorage.setItem('kt.searchHistory.anime', JSON.stringify(['Glass Harbour', 'Paper Lanterns']));
  localStorage.setItem('kt.searchHistory.tv', JSON.stringify(['Quiet Orbit']));
  const OLD_NOTE = [{ id: 'n1', show: 4242, ep: 3, text: 'the lighthouse scene', at: 1, edited: 1 }];
  __meta.set('anime-notes:4242', OLD_NOTE);
  const P = await load('library/profiles.ts'); P.migrate({});
  const H = await load('ui/searchHistory.ts'); const N = await load('anime/notes.ts');
  ok('migration: profile 1 sees the searches of before, in their order', H.historyOf('anime').join('|') === 'Glass Harbour|Paper Lanterns' && H.historyOf('tv').join('|') === 'Quiet Orbit', [H.historyOf('anime'), H.historyOf('tv')]);
  ok('migration: no key moved (the old keys are profile 1\'s)', localStorage.getItem('kt.searchHistory.anime') === JSON.stringify(['Glass Harbour', 'Paper Lanterns']) && P.pk('kt.searchHistory.anime') === 'kt.searchHistory.anime');
  ok('migration: profile 1 sees its episode notes of before', (await N.notesOf(4242)).map((x) => x.text).join() === 'the lighthouse scene' && __meta.has('anime-notes:4242'));

  // ---------- isolation
  const two = P.addProfile('Second'); P.setActive(two.id);
  ok('profile 2 starts with no searches and no notes', H.historyOf('anime').length === 0 && H.historyOf('tv').length === 0 && (await N.notesOf(4242)).length === 0);
  H.remember('anime', 'Velvet Comet'); H.remember('tv', 'North Ferry');
  await N.saveNote({ show: 4242, ep: 5, text: 'my own thought' }); await N.saveNote({ show: 77, ep: 1, text: 'a second show' });
  ok('profile 2 keeps its own searches, under kt.p.<id>.', H.historyOf('anime').join() === 'Velvet Comet' && localStorage.getItem(`kt.p.${two.id}.searchHistory.anime`) === JSON.stringify(['Velvet Comet']), [...localStorage.m.keys()]);
  ok('profile 2 keeps its own notes, under its own database keys', (await N.notesOf(4242)).map((x) => x.text).join() === 'my own thought' && __meta.has(`p.${two.id}.anime-notes:4242`) && __meta.has(`p.${two.id}.anime-notes:77`), [...__meta.keys()]);
  ok('profile 1\'s stores untouched by profile 2', localStorage.getItem('kt.searchHistory.anime') === JSON.stringify(['Glass Harbour', 'Paper Lanterns']) && JSON.stringify(__meta.get('anime-notes:4242')) === JSON.stringify(OLD_NOTE) && !__meta.has('anime-notes:77'));
  P.setActive('p1');
  ok('back on profile 1: its searches, none of profile 2\'s', H.historyOf('anime').join('|') === 'Glass Harbour|Paper Lanterns' && !H.historyOf('tv').includes('North Ferry'));
  ok('back on profile 1: its notes, none of profile 2\'s', (await N.notesOf(4242)).map((x) => x.text).join() === 'the lighthouse scene' && (await N.notesOf(77)).length === 0);
  H.forget('anime');
  P.setActive(two.id);
  ok('«Clear» on profile 1 leaves profile 2\'s searches', H.historyOf('anime').join() === 'Velvet Comet');
  const note2 = (await N.notesOf(4242))[0]; await N.deleteNote(4242, note2.id); P.setActive('p1');
  ok('a note deleted on profile 2 leaves profile 1\'s', (await N.notesOf(4242)).length === 1 && !__meta.has(`p.${two.id}.anime-notes:4242`));

  // ---------- a profile's export carries its searches; a profile deleted takes them with it
  P.setActive(two.id); const file = P.exportProfile(two.id); P.setActive('p1');
  ok('a profile\'s export carries its searches', JSON.parse(file).data['kt.searchHistory.tv'] === JSON.stringify(['North Ferry']), JSON.parse(file).data);
  const imp = P.importProfile(file);
  ok('…and its import gives them to the new profile', imp.ok && localStorage.getItem(`kt.p.${imp.profile.id}.searchHistory.tv`) === JSON.stringify(['North Ferry']));
  ok('profile 2 deleted (not in use) → at the next start its searches are gone, profile 1\'s kept', P.removeProfile(two.id) && P.purgeGone('another-run') === 1 && localStorage.getItem(`kt.p.${two.id}.searchHistory.tv`) === null && localStorage.getItem('kt.searchHistory.tv') === JSON.stringify(['Quiet Orbit']));

  // ---------- backup.ts: old and new backups
  const B = await load('backup.ts');
  fresh(); const P2 = await load('library/profiles.ts'); P2.migrate({}); const H2 = await load('ui/searchHistory.ts');
  const oldBackup = JSON.stringify({ app: 'kurokawa-tools', kind: 'settings', version: 1, at: '2026-01-01T00:00:00.000Z', data: { 'kt.searchHistory.anime': JSON.stringify(['Glass Harbour']), 'kt.searchHistory.tv': JSON.stringify(['Quiet Orbit']) } });
  ok('an old backup (no profiles) restores: its searches are profile 1\'s', B.restoreBackup(oldBackup) === 2 && H2.historyOf('anime').join() === 'Glass Harbour' && H2.historyOf('tv').join() === 'Quiet Orbit');
  const q = P2.addProfile('Q'); P2.setActive(q.id); H2.remember('anime', 'Velvet Comet'); P2.setActive('p1');
  const newBackup = B.backupText();
  ok('a new backup holds each profile\'s searches', JSON.parse(newBackup).data['kt.searchHistory.anime'] === JSON.stringify(['Glass Harbour']) && JSON.parse(newBackup).data[`kt.p.${q.id}.searchHistory.anime`] === JSON.stringify(['Velvet Comet']));
  fresh(); B.restoreBackup(newBackup); P2.reread();
  const p1Sees = H2.historyOf('anime').join(); P2.setActive(q.id); const qSees = H2.historyOf('anime').join();
  ok('the new backup restored: each profile sees its own searches again', p1Sees === 'Glass Harbour' && qSees === 'Velvet Comet', { p1Sees, qSees });

  console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
