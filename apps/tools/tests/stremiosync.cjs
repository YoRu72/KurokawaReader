// The Stremio account, in node against tests/stremiofake.cjs (never the real sites):
//   · the watched bitfield: a field packed by hand read as the right episodes (season 0 first), one written before a
//     special was added still read right (its anchor), written and read back the same;
//   · sign-in: a wrong password refused («login»), the right one keeps the session key and the email, never the
//     password; another profile is signed out; the key never travels in a backup;
//   · the first sync: watched films and episodes brought, part-watched into Continue watching (seconds, the episode),
//     the library into «From Stremio», a title taken out of the library and one without an IMDb id not taken; the
//     marks made here sent (a film Stremio lacks goes in as watched only; an episode merged into the series' field);
//   · an unchanged library is not read again; a change made in another app is brought;
//   · a mark made here written soon after, and an un-marking taken away there;
//   · a write that cannot go waits (by title) and is sent later; one Stremio has newer is dropped;
//   · a session that ended: the sync fails «auth» and says so; the account's add-ons listed (local ones left out,
//     the built-in ones marked); sign-out ends the session and forgets everything but the switches.
const path = require('node:path'); const zlib = require('node:zlib'); const esb = require('esbuild');
const { makeFake, toFake, ACCOUNT } = require('./stremiofake.cjs');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 600)); if (c) passes++; else fails++; };
class Mem { constructor() { this.m = new Map(); } get length() { return this.m.size; } key(i) { return [...this.m.keys()][i] ?? null; } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }
globalThis.localStorage = new Mem(); globalThis.sessionStorage = new Mem();
let PORT = 0;
globalThis.window = {
  setTimeout, clearTimeout, addEventListener() {}, removeEventListener() {},
  kurokawaTools: { http: async (o) => {
    const r = await fetch(toFake(o.url, PORT), { method: o.method, headers: o.headers, body: o.body });
    const headers = {}; r.headers.forEach((v, k) => { headers[k] = v; });
    return { status: r.status, url: o.url, headers, body: await r.text() };
  } },
};
const load = async () => {
  const out = await esb.build({ stdin: { contents: "export * as S from './sync/stremio'; export * as C from './sync/stremioCore'; export * as lib from './tv/library'; export * as col from './library/collections'; export * as P from './library/profiles'; export * as prefs from './player/prefs'; export { backupKey } from './backup';", resolveDir: SRC, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports;
};
const b64 = (bytes) => zlib.deflateSync(Buffer.from(bytes)).toString('base64');

(async () => {
  const F = makeFake(); PORT = await F.listen();
  const M = await load(); const { S, C, lib, col, P, prefs } = M; P.migrate({});
  const keys = (set) => [...set].sort().join();

  // ---------- the bitfield
  const vids = F.meta('series', 'tt0200001').videos;
  // (Sorted: S0E1 0, S1E1 1, S1E2 2, S1E3 3, S1E4 4, S1E5 5, S2E1 6 … — bits 1, 2 and 6 set; the anchor the last of them.)
  const field = `tt0200001:2:1:7:${b64([0x46, 0])}`;
  ok('a field packed by hand: its episodes read (season 0 counted first)', keys(await C.decodeWatched(field, vids)) === '1:1,1:2,2:1', [...await C.decodeWatched(field, vids)]);
  const more = [{ id: 'tt0200001:0:2', season: 0, episode: 2, released: '2019-06-01T00:00:00.000Z' }, ...vids];
  ok('a special added since it was written: the anchor keeps the marks on their episodes', keys(await C.decodeWatched(field, more)) === '1:1,1:2,2:1', [...await C.decodeWatched(field, more)]);
  const enc = await C.encodeWatched(new Set(['1:3', '2:2', '0:1']), vids);
  ok('written and read back the same, anchored on the last one', /^tt0200001:2:2:8:/.test(enc) && keys(await C.decodeWatched(enc, vids)) === '0:1,1:3,2:2', enc);
  ok('the bits as Stremio packs them (zlib; S0E1, S1E3, S2E2 → 0x89 0x00)', Buffer.compare(zlib.inflateSync(Buffer.from(enc.split(':').pop(), 'base64')), Buffer.from([0x89, 0])) === 0, enc);
  ok('nothing read from a field that is not one', (await C.decodeWatched('garbage', vids)).size === 0 && (await C.decodeWatched(field, [])).size === 0);

  // ---------- sign-in
  let why = ''; try { await S.signIn(ACCOUNT.email, 'not-it'); } catch (e) { why = e.why; }
  ok('a wrong password refused as «login», nothing kept', why === 'login' && !S.signedIn(), why);
  await S.signIn(ACCOUNT.email, ACCOUNT.password);
  const all = () => [...localStorage.m.entries()].map(([k, v]) => `${k}=${v}`).join('\n');
  ok('signed in: the session key and the email kept, never the password', S.signedIn() && S.tok().name === ACCOUNT.email && !all().includes(ACCOUNT.password));
  ok('the session key never travels in a settings backup', !M.backupKey(S.TOKEN_KEY('p1')) && M.backupKey('kt.sync.stremio.p1.state'));

  // ---------- the first sync
  const now = Date.now(); const iso = (ms) => new Date(ms).toISOString();
  F.item({ id: 'tt0100001', state: { flaggedWatched: 1, timesWatched: 1 }, at: iso(now - 5 * 864e5) });
  F.item({ id: 'tt0200001', type: 'series', removed: true, temp: true, state: { watched: field }, at: iso(now - 4 * 864e5) });
  F.item({ id: 'tt0100002', removed: true, temp: true, state: { timeOffset: 30 * 60e3, duration: 100 * 60e3 }, at: iso(now - 3 * 864e5) });
  F.item({ id: 'tt0100003', removed: true, temp: false, state: { flaggedWatched: 1 }, at: iso(now - 2 * 864e5) });
  F.item({ id: 'kitsu:7', type: 'series', name: 'Made-up Anime', state: { watched: 'kitsu:7:1:2:abc' } });
  lib.setSeen('tt0100009', true); lib.setSeen('tt0200001:1:3', true);
  const r1 = await S.syncNow({ colName: 'From Stremio' });
  const seen = lib.seen();
  ok('watched films and episodes brought (not the one taken out of the library)', ['tt0100001', 'tt0200001:1:1', 'tt0200001:1:2', 'tt0200001:2:1'].every((k) => k in seen) && !('tt0100003' in seen), Object.keys(seen));
  const mem = Object.entries(prefs.memories()).find(([, m]) => m.imdbId === 'tt0100002');
  ok('a part-watched film into Continue watching (seconds, its name)', !!mem && mem[1].pos === 1800 && mem[1].duration === 6000 && mem[1].show === 'Quiet Orchard' && mem[0] === 'online:tt0100002::', mem);
  const c = col.collections().find((x) => x.name === 'From Stremio');
  ok('the library into «From Stremio» (only what is in it, with an IMDb id)', !!c && c.items.map((x) => x.id).join() === 'tt0100001', c);
  const film = F.S.items.get('tt0100009');
  ok('a film marked here and not there: sent as watched only (not added to the library)', !!film && film.state.flaggedWatched === 1 && film.name === 'Glass Meridian' && film.removed === true && film.temp === true, film);
  ok('an episode marked here: merged into the series\' field', keys(await C.decodeWatched(F.S.items.get('tt0200001').state.watched, vids)) === '1:1,1:2,1:3,2:1');
  ok('the result line: brought (4 marks, 1 place, 1 title), sent 2, skipped the anime ones', r1.brought === 6 && r1.sent === 2 && r1.skipped >= 2, r1);
  ok('the time and the result kept, no error', !!S.state().last && !S.state().error);

  // ---------- unchanged, then changed elsewhere
  await S.syncNow({ colName: 'From Stremio' }); // (the titles written last time read once more)
  F.S.log.length = 0; const r2 = await S.syncNow({ colName: 'From Stremio' });
  ok('an unchanged library: not read again, nothing brought or sent', !F.S.log.some((x) => x.call === 'datastoreGet' && x.body.ids.length) && r2.brought === 0 && r2.sent === 0, { r2, log: F.S.log.map((x) => x.call) });
  const sh = F.S.items.get('tt0200001'); sh.state.watched = await C.encodeWatched(new Set(['1:1', '1:2', '1:3', '2:1', '2:2']), vids); sh._mtime = iso(Date.now() + 1000);
  await S.syncNow({ colName: 'From Stremio' });
  ok('an episode watched in another app: brought', 'tt0200001:2:2' in lib.seen());

  // ---------- written soon after a mark
  lib.setSeen('tt0200001:1:4', true); lib.setSeen('tt0100009', false);
  const n = await S.pushNow();
  ok('a mark made here written there, an un-marking taken away', n === 2 && (await C.decodeWatched(F.S.items.get('tt0200001').state.watched, vids)).has('1:4') && F.S.items.get('tt0100009').state.flaggedWatched === 0, { n, film: F.S.items.get('tt0100009').state });
  ok('…and once only', (await S.pushNow()) === 0);

  // ---------- waiting writes
  F.S.fail.put = 1; lib.setSeen('tt0200001:1:5', true); await S.pushNow();
  ok('a write that could not go waits (by title)', Object.keys(S.queued()).join() === 'tt0200001', S.queued());
  ok('…sent later', (await S.flushWrites()) === 1 && !Object.keys(S.queued()).length && (await C.decodeWatched(F.S.items.get('tt0200001').state.watched, vids)).has('1:5'));
  F.S.fail.put = 1; lib.setSeen('tt0100001', false); await S.pushNow();
  const waiting = S.queued().tt0100001.item; F.S.items.get('tt0100001')._mtime = iso(Date.parse(waiting._mtime) + 5000); F.S.items.get('tt0100001').state.flaggedWatched = 1; F.S.log.length = 0;
  await S.flushWrites();
  ok('a waiting write Stremio has something newer than: dropped, not sent', !Object.keys(S.queued()).length && !F.S.log.some((x) => x.call === 'datastorePut') && F.S.items.get('tt0100001').state.flaggedWatched === 1);
  ok('a write made from what Stremio has, in the same second as the last one, is not taken for stale', !C.staleWrite({ item: { _id: 'tt1', _mtime: iso(5000) }, base: 4500 }, { _id: 'tt1', _mtime: iso(4500) }));
  ok('two waits of one title: the newer kept', (() => { const a = { _id: 'tt1', _mtime: iso(1000) }, b = { _id: 'tt1', _mtime: iso(2000) }; return C.enqueueWrite(C.enqueueWrite({}, b, 0), a, 0).tt1.item === b && C.enqueueWrite(C.enqueueWrite({}, a, 0), b, 0).tt1.item === b; })());

  // ---------- another profile
  const p2 = P.addProfile('Second'); P.setActive(p2.id);
  ok('another profile is not signed in', !S.signedIn());
  P.setActive('p1');

  // ---------- add-ons
  F.S.addons = [
    { transportUrl: 'https://v3-cinemeta.strem.io/manifest.json', manifest: { name: 'Cinemeta' }, flags: { official: true, protected: true } },
    { transportUrl: 'http://127.0.0.1:11470/local-addon/manifest.json', manifest: { name: 'Local Files' }, flags: { official: true } },
    { transportUrl: 'https://addon.example/abc/manifest.json', manifest: { name: 'Made-up Streams', logo: 'https://addon.example/logo.png' }, flags: {} },
  ];
  const ads = await S.addons();
  ok('the account\'s add-ons: https ones only, the built-in one marked', ads.length === 2 && ads[0].official && !ads[1].official && ads[1].name === 'Made-up Streams' && ads[1].host === 'addon.example', ads);

  // ---------- a session that ended
  F.S.sessions.clear(); let err = '';
  try { await S.syncNow({ colName: 'From Stremio' }); } catch (e) { err = e.why; }
  ok('a session that ended: the sync fails «auth», the block says so', err === 'auth' && S.state().error?.why === 'auth', err);

  // ---------- sign-out
  await S.signIn(ACCOUNT.email, ACCOUNT.password); S.setPrefs({ library: false }); F.S.fail.put = 1; lib.setSeen('tt0100002', true); await S.pushNow();
  await S.signOut();
  ok('signed out: the session ended there, everything forgotten here but the switches', F.S.logouts === 1 && !S.signedIn() && !Object.keys(S.queued()).length && !S.state().memo.at && S.state().prefs.library === false);
  P.setActive(p2.id); localStorage.setItem(`kt.sync.stremio.${p2.id}.token`, JSON.stringify({ access: 'x', name: 'y', at: 1 })); P.setActive('p1');
  P.removeProfile(p2.id); P.purgeGone('another-run');
  ok('a deleted profile\'s Stremio sign-in is forgotten', localStorage.getItem(`kt.sync.stremio.${p2.id}.token`) === null);

  F.close(); console.log(`\n${passes} ok, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
