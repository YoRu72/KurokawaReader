// Profiles (src/library/profiles.ts), in node with a storage made here:
//   · migration: an install with data and no profiles → profile 1 holds every store exactly as it was (no key moved);
//     run twice → the same; the old «Hide unreleased» setting becomes profile 1's home layout; a registry that cannot be
//     read is made again from the stores found (no profile lost);
//   · isolation: a second profile's stores are its own — written and read through pk() — and profile 1's untouched;
//     the player's memory, the TV library and seen marks, watched downloads (the real modules) follow the profile;
//   · PIN: kept as salt + PBKDF2 hash (never the digits), right/wrong, 5 wrong → a 30 s wait, then tries again;
//   · six at most; delete: never the last nor the one in use, Undo until the app closes, emptied at the next start;
//   · export → import: the same stores in a new profile, nothing else of the file kept.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 400)); if (c) passes++; else fails++; };
class Mem { constructor() { this.m = new Map(); } get length() { return this.m.size; } key(i) { return [...this.m.keys()][i] ?? null; } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } clear() { this.m.clear(); } }
const load = async (f) => {
  const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent',
    plugins: [{ name: 'stub', setup(b) { b.onResolve({ filter: /^\.\.\/(settings|engine|native)$/ }, (a) => ({ path: a.path, namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const getSettings = () => ({}); export const updateSettings = () => ({}); export const getEngine = () => ({}); export const nativePlatform = () => "web";' })); } }] });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports;
};
const fresh = () => { globalThis.localStorage = new Mem(); globalThis.sessionStorage = new Mem(); };
const dump = () => Object.fromEntries([...localStorage.m.entries()].filter(([k]) => !k.startsWith('kt.profiles')));

(async () => {
  // ---------- migration
  fresh();
  const OLD = { 'kt.player.memory': JSON.stringify({ '/v/a.mkv': { pos: 600, duration: 1440, at: 5, imdbId: 'tt3000001', season: 1, episode: 2 } }), 'kt.tv.seen': JSON.stringify({ 'tt3000001:1:1': 4 }), 'kt.tv.watchlist': JSON.stringify([{ id: 'tt3000001', type: 'series', name: 'Glass Harbour', added: 3 }]), 'kt.watchedTasks': JSON.stringify({ t1: 7 }), 'kt.settings': JSON.stringify({ hideUnreleased: true }), 'kt.player': '{"subSize":120}' };
  for (const [k, v] of Object.entries(OLD)) localStorage.setItem(k, v);
  const P = await load('library/profiles.ts');
  const made = P.migrate({ hideUnreleased: true });
  const after1 = dump(); const reg1 = localStorage.getItem('kt.profiles');
  ok('migration: the registry is made, with one profile (p1) in use', made && P.profiles().length === 1 && P.activeId() === 'p1', P.registry());
  ok('migration: every old store is still there, byte for byte (nothing moved, nothing lost)', Object.entries(OLD).every(([k, v]) => after1[k] === v), after1);
  ok('migration: profile 1 reads the old stores through pk()', P.pk('kt.tv.seen') === 'kt.tv.seen' && P.pk('kt.player.memory') === 'kt.player.memory');
  ok('migration: the old «Hide unreleased» became profile 1\'s home layout', JSON.parse(localStorage.getItem('kt.home.layout')).hideUnreleased === true);
  P.reread(); const made2 = P.migrate({ hideUnreleased: false });
  ok('migration twice: nothing made, nothing changed', !made2 && localStorage.getItem('kt.profiles') === reg1 && JSON.stringify(dump()) === JSON.stringify(after1));
  // (an unreadable registry: made again from the stores found)
  const p2 = P.addProfile('Mina'); localStorage.setItem(P.keyFor('kt.tv.seen', p2.id), '{"x":1}');
  localStorage.setItem('kt.profiles', '{not json'); P.reread(); P.migrate({});
  ok('a registry that cannot be read is made again from the stores found (no profile lost)', P.profiles().map((p) => p.id).join() === `p1,${p2.id}` && localStorage.getItem(P.keyFor('kt.tv.seen', p2.id)) === '{"x":1}', P.registry());

  // ---------- isolation, with the real stores
  fresh(); for (const [k, v] of Object.entries(OLD)) localStorage.setItem(k, v);
  const Q = await load('library/profiles.ts'); Q.migrate({});
  const two = Q.addProfile('Second'); Q.setActive(two.id);
  ok('a second profile\'s stores sit under kt.p.<id>.', Q.pk('kt.tv.seen') === `kt.p.${two.id}.tv.seen`, Q.pk('kt.tv.seen'));
  // (the modules read the profile in use at each call: loaded with this storage)
  const lib = await load('tv/library.ts'); const prefs = await load('player/prefs.ts');
  ok('profile 2 starts empty: no watchlist, nothing seen, no player memory', lib.watchlist().length === 0 && Object.keys(lib.seen()).length === 0 && prefs.history().length === 0);
  lib.setSeen('tt3999999', true); prefs.remember('/v/b.mkv', { pos: 30, duration: 100 });
  ok('profile 2 writes its own stores', !!localStorage.getItem(`kt.p.${two.id}.tv.seen`) && !!localStorage.getItem(`kt.p.${two.id}.player.memory`));
  ok('profile 1\'s stores are untouched', localStorage.getItem('kt.tv.seen') === OLD['kt.tv.seen'] && localStorage.getItem('kt.player.memory') === OLD['kt.player.memory']);
  ok('shared: the app\'s settings and the player\'s preferences are one for all', Q.pk === Q.pk && !Q.PROFILE_KEYS.includes('kt.settings') && !Q.PROFILE_KEYS.includes('kt.player'));
  const qu = await load('library/queue.ts'); qu.setStopAtEnd(true); const armed2 = qu.stopAtEnd();
  Q.setActive('p1');
  ok('«Stop when the queue ends» is the profile\'s own: armed on profile 2, not on profile 1', armed2 && !qu.stopAtEnd() && localStorage.getItem('kt.queue.stopAtEnd') === null && Q.PROFILE_KEYS.includes('kt.queue.stopAtEnd'));
  ok('back on profile 1: its watchlist, seen marks and memory as they were; none of profile 2\'s', lib.watchlist().length === 1 && lib.isSeen('tt3000001:1:1') && !lib.isSeen('tt3999999') && prefs.history().length === 1 && prefs.history()[0].key === '/v/a.mkv');

  // ---------- PIN
  const ok1 = await Q.setPin(two.id, '4821'); const stored = localStorage.getItem('kt.profiles');
  ok('a PIN is kept as salt + hash (PBKDF2), never the digits', ok1 && !stored.includes('4821') && /"salt":"[0-9a-f]{32}","hash":"[0-9a-f]{64}","iter":120000/.test(stored), stored.slice(0, 300));
  ok('a PIN must be four digits', !(await Q.setPin(two.id, '12a4')) && !(await Q.setPin(two.id, '123')));
  ok('the right PIN opens', (await Q.checkPin(two.id, '4821')).ok === true);
  const salts = new Set(); for (let i = 0; i < 2; i++) { const h = await Q.hashPin('4821'); salts.add(h.salt + h.hash); }
  ok('the same PIN hashes differently each time (a new salt)', salts.size === 2);
  let t0 = 1_000_000; const tries = []; for (let i = 0; i < 5; i++) tries.push(await Q.checkPin(two.id, '0000', t0));
  ok('wrong PINs: tries left 4, 3, 2, 1, then a 30 s wait', tries.map((x) => x.left).join() === '4,3,2,1,0' && tries[4].wait === 30000, tries);
  const during = await Q.checkPin(two.id, '4821', t0 + 10000);
  ok('during the wait even the right PIN is refused, with the time left', during.ok === false && during.wait === 20000, during);
  ok('after the wait the right PIN opens again', (await Q.checkPin(two.id, '4821', t0 + 30001)).ok === true);
  await Q.setPin(two.id, null); ok('the PIN taken off: no hash kept, the profile opens', !Q.profileOf(two.id).pin && (await Q.checkPin(two.id, '')).ok);
  await Q.setPin(two.id, '1357'); Q.setAsk(false);
  ok('«Who is watching?» at the start: asked with several profiles and «Ask at start»; with it off, only for a PIN on the one in use', (() => { const a = Q.askAtStart(); Q.setActive(two.id); const b = Q.askAtStart(); Q.setActive('p1'); Q.setAsk(true); return !a && b && Q.askAtStart(); })());

  // ---------- six at most; delete with Undo; emptied at the next start
  for (let i = 0; i < 6; i++) Q.addProfile(`P${i}`);
  ok('six profiles at most', Q.profiles().length === 6 && Q.addProfile('seventh') === null);
  ok('the one in use cannot be deleted', !Q.removeProfile('p1'));
  ok('a profile deleted is hidden; Undo brings it back with its stores', Q.removeProfile(two.id) && !Q.profileOf(two.id) && Q.undoRemove(two.id) && !!Q.profileOf(two.id) && !!localStorage.getItem(`kt.p.${two.id}.tv.seen`));
  Q.removeProfile(two.id); Q.purgeGone(Q.sessionId());
  ok('deleted in this run: kept until the app closes', !!localStorage.getItem(`kt.p.${two.id}.tv.seen`) && Q.registry().list.some((p) => p.id === two.id));
  globalThis.sessionStorage = new Mem(); Q.reread(); Q.migrate({});
  ok('the next start empties it for good (its stores gone, its entry gone)', !localStorage.getItem(`kt.p.${two.id}.tv.seen`) && !localStorage.getItem(`kt.p.${two.id}.player.memory`) && !Q.registry().list.some((p) => p.id === two.id) && localStorage.getItem('kt.tv.seen') === OLD['kt.tv.seen']);
  const nid = (() => { while (Q.profiles().length > 1) { const x = Q.profiles().find((p) => p.id !== 'p1'); Q.removeProfile(x.id); } globalThis.sessionStorage = new Mem(); Q.reread(); Q.migrate({}); return Q.addProfile('new').id; })();
  ok('a new profile never takes a deleted one\'s number', nid !== two.id && Number(nid.slice(1)) > Number(two.id.slice(1)), nid);
  ok('the last profile cannot be deleted', (() => { const x = Q.profiles().find((p) => p.id !== 'p1'); Q.removeProfile(x.id); return Q.profiles().length === 1 && !Q.removeProfile('p1'); })());

  // ---------- export → import
  Q.setActive('p1'); const file = Q.exportProfile('p1');
  ok('export: the profile\'s stores, no PIN', JSON.parse(file).data['kt.tv.seen'] === OLD['kt.tv.seen'] && !/"pin"/.test(file));
  const evil = JSON.parse(file); evil.data['kt.settings'] = '{"addons":["x"]}'; evil.data['kt.cw'] = 'not json'; evil.extra = '<script>';
  const r = Q.importProfile(JSON.stringify(evil), 'Imported');
  ok('import: a new profile with the same stores; other keys and unreadable values dropped', r.ok && localStorage.getItem(Q.keyFor('kt.tv.seen', r.profile.id)) === OLD['kt.tv.seen'] && !localStorage.getItem(Q.keyFor('kt.settings', r.profile.id)) && !localStorage.getItem(Q.keyFor('kt.cw', r.profile.id)) && JSON.parse(localStorage.getItem('kt.settings')).hideUnreleased === true, r);
  ok('import: not a profile file → nothing made', Q.importProfile('{"app":"x"}').ok === false && Q.importProfile('garbage').ok === false && Q.importProfile('x'.repeat(Q.PROFILE_FILE_MAX + 1)).why === 'size');
  // (The Videos page's playlists are a profile's own like the TV and Anime lists: they left no trace in its file, and stayed behind when the first profile was deleted.)
  Q.setActive('p1'); const pl = await load('video/playlists.ts'); pl.createPlaylist('Nights', [{ path: '/v/a.mkv', name: 'a', added: 1 }]); for (const x of Q.profiles()) if (x.id !== 'p1') Q.removeProfile(x.id); Q.purgeGone('later');
  const back = Q.importProfile(Q.exportProfile('p1'), 'Back'); Q.setActive(back.profile?.id ?? 'p1'); const there = pl.playlists().map((x) => `${x.name}:${x.items.length}`).join(); Q.removeProfile('p1'); Q.purgeGone('later still');
  ok('a profile\'s playlists go out and come in with it, and go when it is deleted', there === 'Nights:1' && localStorage.getItem('kt.playlists') === null && localStorage.getItem('kt.tv.seen') === null && pl.playlists().length === 1, { there, p1: localStorage.getItem('kt.playlists') });

  // (No room for all of it: nothing is left behind, and it is not said to be imported.)
  { const file2 = Q.exportProfile(Q.activeId()); const n0 = Q.profiles().length, k0 = localStorage.length; const set = localStorage.setItem; localStorage.setItem = function (k, v) { if (/playlists$/.test(k)) throw new Error('QuotaExceededError'); return set.call(this, k, v); };
    const r2 = Q.importProfile(file2, 'Big'); localStorage.setItem = set; ok('import: a file the storage has no room for → said so, no half profile', r2.ok === false && r2.why === 'room' && Q.profiles().length === n0 && localStorage.length === k0, { r2, n: Q.profiles().length, k0, k: localStorage.length }); }

  console.log(`\n${passes} ok, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
