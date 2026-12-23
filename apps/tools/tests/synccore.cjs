// Sync with the tracking services, in node against tests/syncfake.cjs (never the real services):
//   · the rules (core.ts): first sync brings and sends, never un-marks; a mark taken away here after a sync is taken
//     away there (tombstone) unless watched there since; rewatches; skipped counts; waits; the bounded queue;
//   · sign-in by device code / PIN: pending, slow down (longer wait), expired, denied, cancelled, the secret only
//     where needed, no creds → refused; sign-out revokes where offered and always forgets;
//   · a whole sync each way, incremental from the activity stamps, unchanged → no pull; 429 + Retry-After waited,
//     too long → «busy» error kept for the card; 5xx retried with doubling waits; the token renewed;
//   · the watchlist into the library (never duplicated; one taken out stays out) and local additions sent once; resume positions brought;
//   · the scrobbler: start after the first wait, pause, stop at the watched mark (counted, not sent again by the sync),
//     rewatch off → nothing, offline → queued (oldest dropped past 50) and sent later;
//   · per profile: another profile is signed out, deleting a profile forgets its sign-in; no sync key in a profile's
//     export and no token or secret in a settings backup.
const path = require('node:path'); const esb = require('esbuild');
const { makeFake, toFake } = require('./syncfake.cjs');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 500)); if (c) passes++; else fails++; };
class Mem { constructor() { this.m = new Map(); } get length() { return this.m.size; } key(i) { return [...this.m.keys()][i] ?? null; } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }
globalThis.localStorage = new Mem(); globalThis.sessionStorage = new Mem();
let PORT = 0; let offline = false;
globalThis.window = {
  setTimeout, clearTimeout, addEventListener() {}, removeEventListener() {},
  kurokawaTools: { http: async (o) => {
    if (offline) throw new Error('offline');
    const r = await fetch(toFake(o.url, PORT), { method: o.method, headers: o.headers, body: o.body });
    const headers = {}; r.headers.forEach((v, k) => { headers[k] = v; });
    return { status: r.status, url: o.url, headers, body: await r.text() };
  } },
};
const load = async () => {
  const out = await esb.build({ stdin: { contents: "export * as core from './sync/core'; export * as store from './sync/store'; export * as net from './sync/net'; export * as dev from './sync/device'; export * as run from './sync/run'; export * as scr from './sync/scrobble'; export * as lib from './tv/library'; export * as col from './library/collections'; export * as P from './library/profiles'; export * as prefs from './player/prefs'; export { backupKey } from './backup';", resolveDir: SRC, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' });
  const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await sleep(20); } return false; };

(async () => {
  const F = makeFake(); PORT = await F.listen();
  // (Made-up application values, assembled at run time.)
  F.cfg.clientId = ['cid', 'fake', '01'].join('-'); F.cfg.secret = ['sec', 'fake', '02'].join('-');
  const M = await load(); const { core, store, net, dev, run, scr, lib, col, P, prefs } = M; P.migrate({});
  const waits = []; net.setSleep(async (ms) => { waits.push(ms); });
  const polls = []; dev.setWait(async (ms, sig) => { polls.push(ms); if (!sig.aborted) await sleep(5); });

  // ---------- the rules
  const day = 864e5; const t0 = Date.UTC(2026, 0, 1);
  let p = core.plan({ tt0000001: t0, 'tt0000002:1:1': t0, 'kitsu:5': t0 }, [{ key: 'tt0000003', at: t0 }, { key: 'tt0000002:1:2', at: t0 }, { key: 'tt0000001', at: t0 - day }], 2, core.emptyMemo(), { now: t0 });
  ok('first sync: the remote ones the app lacks brought, the local ones the service lacks sent, nothing taken away', p.bring.map((w) => w.key).sort().join() === 'tt0000002:1:2,tt0000003' && p.send.map((w) => w.key).join() === 'tt0000002:1:1' && !p.remove.length, p);
  ok('skipped: the service\'s items with no id the app reads, and local keys with no IMDb id', p.skipped === 3, p.skipped);
  let memo = core.after(core.emptyMemo(), p, [{ key: 'tt0000003', at: t0 }, { key: 'tt0000002:1:2', at: t0 }, { key: 'tt0000001', at: t0 - day }], { tt0000001: t0, 'tt0000002:1:1': t0, 'tt0000002:1:2': t0, tt0000003: t0 }, t0);
  ok('after the first sync: four keys known on both sides, the time kept', Object.keys(memo.synced).length === 4 && memo.at === t0, memo);
  p = core.plan({ 'tt0000002:1:1': t0, 'tt0000002:1:2': t0, tt0000003: t0 }, [], 0, memo, { now: t0 + day, unmarked: { tt0000001: t0 + 100 } });
  ok('un-marked here after the sync: taken away there (its tombstone time is the un-marking)', p.remove.length === 1 && p.remove[0].key === 'tt0000001' && p.remove[0].at === t0 + 100 && !p.bring.length, p);
  p = core.plan({ 'tt0000002:1:1': t0, 'tt0000002:1:2': t0, tt0000003: t0 }, [{ key: 'tt0000001', at: t0 - day }], 0, memo, { now: t0 + day, unmarked: { tt0000001: t0 + 100 } });
  ok('an older play of an un-marked title is not brought back', !p.bring.length && p.remove.length === 1, p);
  p = core.plan({ 'tt0000002:1:1': t0, 'tt0000002:1:2': t0, tt0000003: t0 }, [{ key: 'tt0000001', at: t0 + 500 }], 0, memo, { now: t0 + day, unmarked: { tt0000001: t0 + 100 } });
  ok('watched there after it was un-marked here: watched wins (brought, not taken away)', p.bring.length === 1 && !p.remove.length, p);
  p = core.plan({ tt0000003: t0 + day, 'tt0000002:1:1': t0, 'tt0000002:1:2': t0, tt0000001: t0 }, [], 0, memo, { rewatch: false });
  ok('a title marked again: not sent with «Count a rewatch» off', !p.send.length, p);
  p = core.plan({ tt0000003: t0 + day, 'tt0000002:1:1': t0, 'tt0000002:1:2': t0, tt0000001: t0 }, [], 0, memo, { rewatch: true });
  ok('…sent as a new play with it on', p.send.length === 1 && p.send[0].key === 'tt0000003', p);
  ok('waits: doubled and capped; Retry-After in seconds or as a date', core.backoff(0) === 1000 && core.backoff(3) === 8000 && core.backoff(20) === 60000 && core.retryAfterMs('7') === 7000 && core.retryAfterMs(new Date(Date.now() + 5000).toUTCString()) > 3000 && core.retryAfterMs('x') === undefined);
  ok('slow down: five seconds more between asks', core.nextInterval(5, 'slow') === 10 && core.nextInterval(5, 'pending') === 5);
  let q = []; let dropped = 0; for (let i = 0; i < 55; i++) { const r = core.enqueue(q, { svc: 'trakt', action: 'stop', key: `tt10000${String(i).padStart(2, '0')}`, progress: 50, at: i }); q = r.q; dropped += r.dropped; }
  ok('the queue keeps 50, the oldest dropped (counted)', q.length === 50 && dropped === 5 && q[0].key === 'tt1000005', { n: q.length, dropped });
  const q2 = core.enqueue(core.enqueue([], { svc: 'trakt', action: 'pause', key: 'tt1000001', progress: 10, at: 1 }).q, { svc: 'trakt', action: 'pause', key: 'tt1000001', progress: 20, at: 2 }).q;
  ok('a newer pause of the same title replaces the older one', q2.length === 1 && q2[0].progress === 20);

  // ---------- sign-in
  let threw = null; try { await dev.signIn(run.DEFS.trakt); } catch (e) { threw = e.why; }
  ok('no client id: sign-in refused before any request', threw === 'creds' && !F.log.length, threw);
  store.setCreds('trakt', { id: F.cfg.clientId });
  threw = null; try { await dev.signIn(run.DEFS.trakt); } catch (e) { threw = e.why; } ok('Trakt\'s device flow needs the secret too', threw === 'creds');
  store.setCreds('trakt', { secret: F.cfg.secret });
  F.S.trakt.poll = ['pending', 'slow', 'pending', 'ok']; polls.length = 0;
  let si = await dev.signIn(run.DEFS.trakt);
  ok('the code and the address shown', si.start.user === 'K7Q2M9XD' && si.start.url === 'https://trakt.tv/activate', si.start);
  let end = await si.done;
  ok('signed in after pending, slow down, pending; the account\'s name read', end.end === 'ok' && end.name === 'keyaru' && store.tok('trakt')?.name === 'keyaru', end);
  ok('the wait grew after «slow down» (1 s, 1 s, 6 s, 6 s)', polls.join() === '1000,1000,6000,6000', polls);
  ok('the secret went only to the token address, never to the API', F.log.filter((r) => r.who === 'trakt' && JSON.stringify(r.body || {}).includes(F.cfg.secret)).every((r) => r.path.startsWith('/oauth/')));
  store.keepTok('trakt', null); F.S.trakt.poll = ['pending', 'expired']; end = await (await dev.signIn(run.DEFS.trakt)).done; ok('a code that ran out ends the sign-in', end.end === 'expired' && !store.signedIn('trakt'), end);
  F.S.trakt.poll = ['denied']; end = await (await dev.signIn(run.DEFS.trakt)).done; ok('refused on the service: ends', end.end === 'denied', end);
  F.S.trakt.poll = []; si = await dev.signIn(run.DEFS.trakt); setTimeout(() => si.cancel(), 30); end = await si.done; ok('cancelled: stops asking', end.end === 'cancelled', end);
  let clock = Date.now(); F.S.trakt.poll = []; si = await dev.signIn(run.DEFS.trakt, () => clock); clock += 601_000; end = await si.done; ok('past its time (the app\'s own clock): expired', end.end === 'expired', end);
  F.S.trakt.poll = ['ok']; end = await (await dev.signIn(run.DEFS.trakt)).done; ok('signed in again', end.end === 'ok');
  store.setCreds('simkl', { id: F.cfg.clientId }); F.S.simkl.poll = ['pending', 'slow', 'ok']; polls.length = 0;
  si = await dev.signIn(run.DEFS.simkl); end = await si.done;
  ok('Simkl\'s PIN: no secret asked, code X4R7P, signed in after a slow down', run.DEFS.simkl.needsSecret === false && si.start.user === 'X4R7P' && end.end === 'ok' && end.name === 'keyaru' && polls.join() === '1000,1000,6000', { end, polls });

  // ---------- a whole sync (Trakt)
  const now0 = Date.now();
  lib.putSeen({ tt0000001: now0 - 3 * day, 'tt0000002:1:1': now0 - 2 * day, 'kitsu:5': now0 });
  F.S.trakt.history.set('tt0000003', now0 - 5 * day); F.S.trakt.history.set('tt0000002:1:2', now0 - day); F.S.trakt.noImdb = 2;
  F.log.length = 0;
  let res = await run.syncNow('trakt');
  ok('first sync: Brought 2 · Sent 2 · Skipped 3', res.brought === 2 && res.sent === 2 && res.skipped === 3, res);
  ok('…the service has them all, the app too, the brought ones with the service\'s times', F.S.trakt.history.has('tt0000001') && F.S.trakt.history.has('tt0000002:1:1') && lib.isSeen('tt0000003') && lib.seen()['tt0000003'] === F.S.trakt.history.get('tt0000003'));
  ok('…the first sync read the whole watched lists', F.log.some((r) => r.path === '/sync/watched/movies') && F.log.some((r) => r.path === '/sync/watched/shows') && !F.log.some((r) => r.path === '/sync/history' && r.method === 'GET'));
  ok('…every call carried the API key, version 2 and the bearer token', F.log.filter((r) => r.who === 'trakt').every((r) => r.headers['trakt-api-key'] === F.cfg.clientId && r.headers['trakt-api-version'] === '2' && /^Bearer /.test(r.headers.authorization || '')));
  ok('…the result kept for the card, no error', store.state('trakt').last?.result.brought === 2 && !store.state('trakt').error);
  F.log.length = 0; res = await run.syncNow('trakt');
  ok('nothing changed on either side: nothing pulled, nothing sent', res.brought === 0 && res.sent === 0 && !F.log.some((r) => /^\/sync\/(history|watched)/.test(r.path) && r.method === 'GET'), { res, paths: F.log.map((r) => r.path) });
  lib.setSeen('tt0000001', false); lib.setSeen('tt0000004', true); F.S.trakt.history.set('tt0000005', Date.now()); F.S.trakt.stamp++;
  F.log.length = 0; res = await run.syncNow('trakt');
  ok('incremental: the history since the last sync (start_at), page by page', F.log.some((r) => r.path === '/sync/history' && r.method === 'GET' && r.query.start_at && r.query.page === '1') && !F.log.some((r) => r.path === '/sync/watched/movies'));
  ok('…the new play there brought, the new mark here sent, the un-marked one taken away there', lib.isSeen('tt0000005') && F.S.trakt.history.has('tt0000004') && !F.S.trakt.history.has('tt0000001') && res.brought === 1 && res.sent === 1, res);
  ok('…and never marked again here', !lib.isSeen('tt0000001'));
  for (let i = 0; i < 25; i++) F.S.trakt.history.set(`tt20000${String(i).padStart(2, '0')}`, Date.now() - i); F.S.trakt.stamp++;
  const D = run.DEFS.trakt; const pulls = D.pull(new Date(0).toISOString()); pulls[0].query.limit = '10';
  let pages = 0; for (let r = pulls[0]; r; pages++) { const a = await net.call(D, r); r = D.readPull(r, a).next; }
  ok('the history\'s pages followed to the end (X-Pagination-Page-Count)', pages >= 3, pages);
  res = await run.syncNow('trakt'); ok('…all 25 brought', res.brought === 25 && lib.isSeen('tt2000024'), res);

  // ---------- rate limits and errors
  waits.length = 0; F.S.trakt.limit = { path: '/sync/last_activities', times: 1, retryAfter: 2 };
  res = await run.syncNow('trakt'); ok('429 with Retry-After 2: waited 2 s, then went on', waits.includes(2000) && !store.state('trakt').error, waits);
  F.S.trakt.limit = { path: '/sync/last_activities', times: 1, retryAfter: 120 }; threw = null;
  try { await run.syncNow('trakt'); } catch (e) { threw = e.why; }
  ok('Retry-After past the cap: not waited, the card\'s one error says busy and when', threw === 'busy' && store.state('trakt').error?.why === 'busy:120', store.state('trakt').error);
  waits.length = 0; F.S.trakt.fail5xx = 2; res = await run.syncNow('trakt');
  ok('server errors: tried again after 1 s, then 2 s; the error cleared', waits.join() === '1000,2000' && !store.state('trakt').error, waits);
  F.S.trakt.fail5xx = 9; threw = null; try { await run.syncNow('trakt'); } catch (e) { threw = e.why; } F.S.trakt.fail5xx = 0;
  ok('still down after the tries: «server» kept as the error', threw === 'server' && store.state('trakt').error?.why === 'server');
  offline = true; threw = null; try { await run.syncNow('trakt'); } catch (e) { threw = e.why; } offline = false;
  ok('offline: «offline»', threw === 'offline' && store.state('trakt').error?.why === 'offline');
  const old = store.tok('trakt').access; store.keepTok('trakt', { ...store.tok('trakt'), exp: Date.now() - 1000 });
  F.log.length = 0; res = await run.syncNow('trakt');
  ok('a token past its time renewed first (refresh token, the secret), then used', F.log.some((r) => r.path === '/oauth/token' && r.body.grant_type === 'refresh_token') && store.tok('trakt').access !== old && !store.state('trakt').error);
  F.S.trakt.tokens.delete(store.tok('trakt').access); F.log.length = 0; res = await run.syncNow('trakt');
  ok('refused with 401: renewed once and the call made again', F.log.filter((r) => r.path === '/oauth/token').length === 1 && !store.state('trakt').error);

  // ---------- watchlist
  F.S.trakt.watchlist.push({ film: true, imdb: 'tt3000001' }, { film: false, imdb: 'tt3000002' }, { film: true, imdb: null });
  res = await run.syncNow('trakt');
  ok('the watchlist brought into the library (one without an id skipped)', lib.inWatchlist('tt3000001') && lib.inWatchlist('tt3000002') && res.brought === 2 && res.skipped >= 1, res);
  lib.toggleWatchlist({ id: 'tt3000002', type: 'series', name: 'x', genres: [] }); res = await run.syncNow('trakt');
  ok('again: nothing doubled; one taken out here stays out, and is not deleted on the service', lib.watchlist().filter((x) => x.id === 'tt3000001').length === 1 && !lib.inWatchlist('tt3000002') && res.brought === 0 && F.S.trakt.watchlist.some((w) => w.imdb === 'tt3000002'), res);
  lib.toggleWatchlist({ id: 'tt3000009', type: 'movie', name: 'Glass Harbour' }); lib.toggleWatchlist({ id: 'tt3000002', type: 'series', name: 'Paper Comets' });
  store.setPrefs('trakt', { watchlistPush: true }); res = await run.syncNow('trakt');
  ok('local watchlist additions sent (only the one the service lacks)', F.S.trakt.wlAdds.length === 1 && JSON.stringify(F.S.trakt.wlAdds[0]) === JSON.stringify({ movies: [{ ids: { imdb: 'tt3000009' } }], shows: [] }), F.S.trakt.wlAdds);
  { const x = lib.watchlist().find((w) => w.id === 'tt3000009'); F.S.trakt.watchlist.push(...(F.S.trakt.watchlist.some((w) => w.imdb === x.id) ? [] : [{ film: true, imdb: x.id }])); lib.toggleWatchlist(x); await run.syncNow('trakt');
    ok('one sent from here and then taken out here: not brought back', !lib.inWatchlist(x.id)); lib.toggleWatchlist(x); }
  F.S.trakt.watchlist = F.S.trakt.watchlist.filter((w) => w.imdb !== 'tt3000009'); res = await run.syncNow('trakt');
  ok('…each sent once', F.S.trakt.wlAdds.length === 1);

  // ---------- resume positions
  prefs.remember('/v/ep.mkv', { pos: 100, duration: 1000, imdbId: 'tt0000002', season: 1, episode: 3 });
  F.S.trakt.playback.push({ key: 'tt0000002:1:3', progress: 42.5, at: Date.now() + 1000 });
  store.setPrefs('trakt', { resume: true }); await run.syncNow('trakt');
  ok('a newer resume position brought into the player\'s memory of the same episode', prefs.memoryOf('/v/ep.mkv').pos === 425, prefs.memoryOf('/v/ep.mkv'));

  // ---------- the scrobbler
  F.S.trakt.scrobbles.length = 0; store.setPrefs('trakt', { resume: false });
  let pct = 10; const sc = scr.scrobbler({ imdbId: 'tt4000001' }, { progress: () => pct, seenBefore: false, startAfterS: 0.15 });
  sc.play(); await sleep(60); sc.pause(); sc.play();
  ok('no start before the first wait has been played', !F.S.trakt.scrobbles.length);
  await until(() => F.S.trakt.scrobbles.length >= 1);
  ok('start after it (counting only time played)', F.S.trakt.scrobbles[0]?.action === 'start' && F.S.trakt.scrobbles[0].body.movie.ids.imdb === 'tt4000001', F.S.trakt.scrobbles);
  pct = 40; sc.pause(); await until(() => F.S.trakt.scrobbles.length >= 2);
  ok('pause sent with the progress', F.S.trakt.scrobbles[1]?.action === 'pause' && F.S.trakt.scrobbles[1].body.progress === 40);
  pct = 92; sc.play(); await until(() => F.S.trakt.scrobbles.length >= 3); sc.watched(); sc.close(); await until(() => F.S.trakt.scrobbles.length >= 4);
  await sleep(100);
  ok('play again: start; the watched mark: stop at 92 %; the close after it sends nothing more', F.S.trakt.scrobbles.map((x) => x.action).join() === 'start,pause,start,stop' && F.S.trakt.scrobbles[3].body.progress === 92, F.S.trakt.scrobbles.map((x) => x.action));
  lib.markWatched('tt4000001'); F.S.trakt.adds.length = 0; res = await run.syncNow('trakt');
  ok('the counted stop is not sent again by the next sync', !F.S.trakt.adds.some((b) => JSON.stringify(b).includes('tt4000001')), F.S.trakt.adds);
  const ep = scr.scrobbler({ imdbId: 'tt4000002', season: 2, episode: 5 }, { progress: () => 30, seenBefore: false, startAfterS: 0.05 }); ep.play(); await until(() => F.S.trakt.scrobbles.length >= 5); ep.close(); await until(() => F.S.trakt.scrobbles.length >= 6);
  ok('an episode: the show\'s id with season and number; closed before the mark: a stop under 80 % (kept as a place)', F.S.trakt.scrobbles[4].body.show?.ids.imdb === 'tt4000002' && F.S.trakt.scrobbles[4].body.episode.season === 2 && F.S.trakt.scrobbles[5].action === 'stop' && F.S.trakt.scrobbles[5].body.progress === 30);
  const n0 = F.S.trakt.scrobbles.length; store.setRewatchNew(false);
  const rw = scr.scrobbler({ imdbId: 'tt4000001' }, { progress: () => 50, seenBefore: true, startAfterS: 0.01 }); rw.play(); await sleep(80); rw.watched(); await sleep(80);
  ok('a rewatch with «Count a rewatch as a new play» off: nothing sent', F.S.trakt.scrobbles.length === n0);
  store.setRewatchNew(true); const rw2 = scr.scrobbler({ imdbId: 'tt4000001' }, { progress: () => 95, seenBefore: true, startAfterS: 0.01 }); rw2.play(); await sleep(80); rw2.watched(); await until(() => F.S.trakt.scrobbles.length >= n0 + 2);
  ok('…on: sent as a new play', F.S.trakt.scrobbles.slice(n0).map((x) => x.action).join() === 'start,stop');
  store.setPrefs('simkl', { scrobble: false });
  offline = true; const t1 = Date.now();
  const off = scr.scrobbler({ imdbId: 'tt4000003' }, { progress: () => 60, seenBefore: false, startAfterS: 0.01 }); off.play(); await sleep(50); off.pause(); off.close(); await sleep(100);
  ok('offline: queued (the start is not; the stop replaces the pause of the same title), playback never waited', store.queue('trakt').map((x) => x.action).join() === 'stop' && Date.now() - t1 < 1500 && /^queued:/.test(store.state('trakt').line?.text || ''), store.queue('trakt'));
  const many = store.queue('trakt'); for (let i = 0; i < 55; i++) many.push({ svc: 'trakt', action: 'stop', key: `tt50000${String(i).padStart(2, '0')}`, progress: 10, at: i }); store.putQueue('trakt', many.slice(0, 50));
  const off2 = scr.scrobbler({ imdbId: 'tt4000004' }, { progress: () => 20, seenBefore: false, startAfterS: 0.01 }); off2.play(); await sleep(50); off2.close(); await sleep(100);
  ok('the queue bounded at 50, the oldest dropped and said in the card\'s line', store.queue('trakt').length === 50 && /^dropped:1$/.test(store.state('trakt').line?.text || ''), { n: store.queue('trakt').length, line: store.state('trakt').line });
  offline = false; const before = F.S.trakt.scrobbles.length; const sent = await scr.flushQueue('trakt');
  ok('back online: the queue sent in order and emptied', sent === 50 && F.S.trakt.scrobbles.length === before + 50 && !store.queue('trakt').length, { sent });

  // ---------- Simkl sync
  lib.setSeen('tt6000001', true); F.S.simkl.history.set('tt6000002', Date.now() - day); F.S.simkl.history.set('tt6000003:1:4', Date.now() - day); F.S.simkl.noImdb = 1;
  store.setPrefs('simkl', { watchlist: false, watchlistPush: false }); F.log.length = 0; res = await run.syncNow('simkl');
  ok('Simkl: history pulled (all-items with episode times), new ones brought, local ones sent (scrobble off: nothing sent)', lib.isSeen('tt6000002') && lib.isSeen('tt6000003:1:4') && res.sent === 0 && res.brought === 2, res);
  store.setPrefs('simkl', { scrobble: true }); F.S.simkl.stamp++; res = await run.syncNow('simkl');
  ok('…with «Send what I watch» on: the marks the service lacks sent', F.S.simkl.history.has('tt6000001') && res.sent > 0, res);
  ok('…every Simkl call carried simkl-api-key', F.log.filter((r) => r.who === 'simkl').every((r) => r.headers['simkl-api-key'] === F.cfg.clientId));
  F.S.simkl.watchlist.push({ film: false, imdb: 'tt7000001' }); store.setPrefs('simkl', { watchlist: true }); await run.syncNow('simkl');
  ok('Simkl\'s plan-to-watch into the library', lib.inWatchlist('tt7000001'));

  // ---------- per profile, sign-out, exports
  const p2 = P.addProfile('Second'); P.setActive(p2.id);
  ok('another profile: not signed in (its own account), the first one\'s sign-in kept', !store.signedIn('trakt') && localStorage.getItem('kt.sync.trakt.p1.token'));
  P.setActive('p1');
  ok('no sync key in a profile\'s export', !/kt\.sync|token|secret/.test(P.exportProfile('p1')));
  const keys = []; for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
  ok('no token and no application secret travel in a settings backup', keys.filter((k) => /^kt\.sync\./.test(k) && M.backupKey(k)).every((k) => !/token|secret/.test(k)) && !M.backupKey('kt.sync.trakt.p1.token') && !M.backupKey('kt.sync.secret.trakt'));
  const access = store.tok('trakt').access; await dev.signOut(run.DEFS.trakt, () => store.forget('trakt'));
  ok('sign-out: the token revoked on the service and forgotten here (the switches kept)', F.S.trakt.revoked.includes(access) && !store.signedIn('trakt') && store.state('trakt').prefs.watchlist === true && !store.state('trakt').memo.at);
  F.log.length = 0; await dev.signOut(run.DEFS.simkl, () => store.forget('simkl'));
  ok('Simkl has no revoke address: nothing asked, forgotten here', !F.log.length && !store.signedIn('simkl'));
  P.setActive(p2.id); localStorage.setItem(`kt.sync.trakt.${p2.id}.token`, JSON.stringify({ access: 'x', name: 'y', at: 1 })); P.setActive('p1');
  P.removeProfile(p2.id); P.purgeGone('another-run');
  ok('a deleted profile\'s sign-in emptied with it', localStorage.getItem(`kt.sync.trakt.${p2.id}.token`) === null);

  F.close(); console.log(`\n${passes} ok, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
