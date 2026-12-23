// Cached torrents played through debrid (src/streams/resolve.ts, src/debrid/prepare.ts, autoplay's play), with
// stand-in services and no network: a link too small to be the video refused and the next service tried; a stream
// not checked yet asked about first; the list's first two cached links prepared (one at a time per service, a request
// under way shared, six a minute), a prepared link used and a bad one let go; Watch now's cached hash going to the
// HTTP player, a refused key said and peer to peer taken, an uncached one or the setting off peer to peer at once;
// a stream already downloaded played from the disk first (its file), one still downloading not.
// «Cache on …»: the service that fetches for later chosen, the magnet handed over, the outcome said.
const path = require('node:path'); const esb = require('esbuild'); const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const DEBRID = `export const magnetFromHash = (h) => 'magnet:?xt=urn:btih:' + h; export const debridServices = async () => globalThis.__services; export const debridMessage = (service, r) => 'msg:' + service + ':' + r.code;`;
const STUBS = {
  debrid: DEBRID, 'debrid/index': DEBRID,
  'ui/dom': `export const toast = (m, kind) => globalThis.__toasts.push([m, kind]);`,
  i18n: `export const t = (k, v) => k + (v ? JSON.stringify(v) : ''); export const localDigits = (n) => String(n);`,
  settings: `export const getSettings = () => ({ playerWith: 'app' });`,
  engine: `export const getEngine = () => ({ streamUrl: 'x', list: async () => globalThis.__tasks ?? [] });`,
  // (The batch in use: its own test is batchuse.cjs.)
  'streams/batch': `export const goOnInBatch = async () => false; export const noteStream = (w, s) => { (globalThis.__noted ??= []).push([w.episode, s.infoHash]); };`,
  'anime/stream': `export const playableUrl = async () => '';`,
  'streams/gather': `export const gather = async () => { throw new Error('no gather here'); };`,
  'views/player': `export const canPlayExternally = () => false; export const openPlayer = async (...a) => { globalThis.__players.push(a); }; export const playTaskFile = async (...a) => { globalThis.__local.push(a); };`,
  'player/starting': `export const openStart = (o) => { const s = { lines: [], closed: false, cancelled: false, status(x) { s.lines.push(x); }, close() { s.closed = true; }, fail() {}, handover() {} }; globalThis.__starts.push(s); return s; };`,
  'streams/pick': `export const pickPrefs = () => globalThis.__prefs; export const lastLinkKey = () => 'k'; export const saveLastLink = (k, s) => { (globalThis.__saved ??= []).push(s.infoHash); }; export const saveBinge = () => {}; export const fallbackActive = () => false;
    export const isEffectivelyEnabled = () => false; export const effectivePrefs = (p) => p; export const pickStream = async () => ({}); export const lastLink = () => null; export const dropLastLink = () => {}; export const bingeOf = () => null; export class FallbackRun {} export const nextCandidate = async () => null; export const UNLIMITED = 999; export const HARD_TIMEOUT_MS = 1;`,
};
const stubPlugin = { name: 'stubs', setup(b) {
  b.onResolve({ filter: /^\.\.?\// }, (a) => { const rel = path.relative(SRC, path.resolve(a.resolveDir, a.path)).replace(/\\/g, '/').replace(/\.ts$/, ''); return STUBS[rel] !== undefined ? { path: rel, namespace: 'stub' } : undefined; });
  b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'js' }));
} };
const MB = 1024 * 1024; const H = (n) => n.toString(16).padStart(40, '0'); const sig = () => new AbortController().signal;
/** A stand-in service: the hashes it holds, the link (or failure) per hash, how long a link takes. */
const svc = (id, o = {}) => {
  const d = { id, name: id.toUpperCase(), plays: [], checks: [],
    async listLibrary() { d.listed = (d.listed ?? 0) + 1; return { ok: true, data: (o.lib ?? []).map((h) => ({ id: h, name: h, hash: h, size: 1 })) }; },
    async cacheCheck(hs) { d.checks.push(hs); const out = {}; for (const h of hs) if ((o.holds ?? []).includes(h)) out[h] = true; return { ok: true, data: out }; },
    async playableUrl(magnet, fileIdx, signal, hint) {
      const h = /btih:([0-9a-f]+)/.exec(magnet)[1]; d.plays.push({ h, fileIdx, hint });
      if (o.wait) await new Promise((r) => setTimeout(r, o.wait));
      const x = (o.links ?? {})[h] ?? { url: `https://${id}.example/${h}.mkv`, name: `${h}.mkv`, size: 900 * MB };
      return x.code ? { ok: false, code: x.code, status: 0 } : { ok: true, data: x };
    } };
  return d;
};

(async () => {
  const out = await esb.build({ stdin: { contents: `export * from './streams/autoplay'; export * as HK from './streams/hooks'; export * as R from './streams/resolve'; export * as P from './debrid/prepare'; export * as C from './streams/cacheLater';`, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, plugins: [stubPlugin], logLevel: 'error' });
  const M = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
  const { R, P, C } = M;
  globalThis.__prefs = { streamDebridCached: true }; globalThis.__toasts = []; globalThis.__players = []; globalThis.__starts = [];

  // ---------- «Cache on …» (src/streams/cacheLater.ts, Harbor's onCache) ----------
  { const queued = []; const tbq = { ...svc('torbox'), name: 'TorBox', queueCache: async (m) => { queued.push(m); return m.includes(H(41)) ? { ok: false, code: 'rate-limited', status: 429 } : { ok: true, data: { id: '9' } }; } };
    const rd = svc('realdebrid');
    ok('the service a torrent is cached on: the first that fetches for later; none can → none', (await C.cacheService([rd, tbq])) === tbq && (await C.cacheService([rd])) === null);
    globalThis.__toasts = [];
    const took = await C.cacheLater({ infoHash: H(40) }, tbq);
    ok('handed over as a magnet, the user told it is being fetched', took === true && queued[0] === `magnet:?xt=urn:btih:${H(40)}` && /^streamCacheQueued/.test(globalThis.__toasts[0]?.[0] ?? ''), { queued, toasts: globalThis.__toasts });
    globalThis.__toasts = [];
    const no = await C.cacheLater({ infoHash: H(41) }, tbq);
    ok('refused: said in the service\'s words, as an error', no === false && globalThis.__toasts[0]?.[0] === 'msg:TorBox:rate-limited' && globalThis.__toasts[0]?.[1] === 'error', globalThis.__toasts);
    ok('no hash, or a service that cannot: nothing asked', (await C.cacheLater({}, tbq)) === false && (await C.cacheLater({ infoHash: H(42) }, rd)) === false && queued.length === 2);
  }
  globalThis.__toasts = [];

  // ---------- the link checked, the services in turn ----------
  ok('a link under 80 MiB is a stub; one of 900 MiB, or of no size given, is taken', !R.validateLink({ url: 'u', name: 'n', size: 10 * MB }) && R.validateLink({ url: 'u', name: 'n', size: 900 * MB }) && R.validateLink({ url: 'u', name: 'n' }));
  let a = svc('torbox'); let b = svc('realdebrid');
  let r = await R.resolveViaDebrids({ infoHash: H(1), cached: { realdebrid: true } }, [a, b], sig());
  ok('only the service holding it is asked; its link comes back', r.ok && r.via === b && a.plays.length === 0 && b.plays.length === 1 && r.data.url === `https://realdebrid.example/${H(1)}.mkv`, r);
  a = svc('torbox', { links: { [H(2)]: { url: 'stub', name: 's', size: 5 * MB } } }); b = svc('realdebrid');
  r = await R.resolveViaDebrids({ infoHash: H(2), fileIdx: 3, cached: { torbox: true, realdebrid: true } }, [a, b], sig(), { season: 1, episode: 2 });
  ok('a stub link refused, the next service tried (file index and episode passed on)', r.ok && r.via === b && a.plays[0].fileIdx === 3 && a.plays[0].hint.episode === 2, r);
  r = await R.resolveViaDebrids({ infoHash: H(3), cached: {} }, [a, b], sig());
  ok('not cached anywhere: not-cached, nothing asked', !r.ok && r.code === 'not-cached' && a.plays.length === 1, r);
  a = svc('torbox', { links: { [H(4)]: { code: 'unauthorized' } } });
  r = await R.resolveViaDebrids({ infoHash: H(4), cached: { torbox: true } }, [a], sig());
  ok('a failure comes back with its code and service', !r.ok && r.code === 'unauthorized' && r.tried[0].debrid === a, r);

  // ---------- a stream not checked yet ----------
  a = svc('torbox', { holds: [H(5)] }); b = svc('realdebrid');
  const s5 = { infoHash: H(5).toUpperCase(), cached: { realdebrid: false } };
  await R.checkCached(s5, [a, b], sig());
  ok('a stream not checked is asked about (each service once, only those not answered yet)', s5.cached.torbox === true && a.checks.length === 1 && a.checks[0][0] === H(5) && b.checks.length === 0, { s5, a: a.checks, b: b.checks });

  // (Real-Debrid answers no cache check: a stream its account holds is cached there — marked as in the library, or found
  // in the account's listing —, so a kept last link from the library plays through it, not peer to peer.)
  b = svc('realdebrid'); const s6 = { infoHash: H(6), cached: {}, inLibrary: { realdebrid: true } };
  await R.checkCached(s6, [b], sig());
  b = svc('realdebrid', { lib: [H(7)] }); const s7 = { infoHash: H(7), cached: {} }; const s8 = { infoHash: H(8), cached: {} };
  await R.checkCached(s7, [b], sig()); await R.checkCached(s8, [b], sig());
  ok('in the account\'s library: cached there (marked so, or by its listing); not held: still not', s6.cached.realdebrid === true && s7.cached.realdebrid === true && s8.cached.realdebrid === undefined, { s6, s7, s8 });

  // ---------- prepared ahead ----------
  a = svc('torbox', { wait: 50 });
  const list = [{ infoHash: H(10), url: 'https://direct', cached: { torbox: true } }, { infoHash: H(11), cached: { torbox: true } }, { infoHash: H(12), cached: {} }, { infoHash: H(13), cached: { torbox: true } }, { infoHash: H(14), cached: { torbox: true } }];
  const sg = P.preparationSignature(list, [a]);
  ok('the signature names the first two cached hash streams', sg.includes(H(11)) && sg.includes(H(13)) && !sg.includes(H(10)) && !sg.includes(H(14)), sg);
  const prep = P.prepareCached(list, [a], undefined, sig());
  await new Promise((res) => setTimeout(res, 10));
  ok('one at a time per service', a.plays.length === 1, a.plays.length);
  r = await R.resolveViaDebrids(list[1], [a], sig());
  ok('a link being prepared is waited for, not asked again', r.ok && a.plays.filter((x) => x.h === H(11)).length === 1, a.plays);
  await prep;
  ok('the first two cached streams prepared, no more (a direct link and an uncached one skipped)', a.plays.map((x) => x.h).join() === [H(11), H(13)].join(), a.plays.map((x) => x.h));
  r = await R.resolveViaDebrids(list[3], [a], sig());
  ok('a prepared link used at once', r.ok && a.plays.length === 2 && r.data.url.endsWith(`${H(13)}.mkv`));
  P.dropPrepared(list[3], a);
  r = await R.resolveViaDebrids(list[3], [a], sig());
  ok('a dropped link asked for again', r.ok && a.plays.length === 3, a.plays.length);

  // ---------- Watch now ----------
  const w = (extra = {}) => { const x = { title: 'Show', target: { kind: 'title', type: 'series', metaId: 'tt1', name: 'Show', season: 1, episode: 2 }, parentId: 'p', type: 'series', videoId: 'v', season: 1, episode: 2, meta: {}, torrents: [], list: () => {}, async torrent(rel) { x.torrents.push(rel); }, ...extra }; return x; };
  const item = (h, cached = {}) => ({ key: h, infoHash: h, cached, sourceName: 'Src', sourceKind: 'addon', release: { title: 'Rel', hash: h }, headers: { Referer: 'addon' } });
  a = svc('torbox', { holds: [H(20)] }); globalThis.__services = [a];
  let wt = w(); await M.play(wt, item(H(20)), globalThis.__prefs, { auto: false, session: null });
  let pl = globalThis.__players.pop();
  ok('Watch now: a cached hash (checked at once) goes to the HTTP player with the service\'s link, not peer to peer', pl && pl[2].origin.url === `https://torbox.example/${H(20)}.mkv` && !Object.keys(pl[2].origin.headers).length && pl[1] === `${H(20)}.mkv` && wt.torrents.length === 0 && a.plays[0].hint.episode === 2, pl && pl[2].origin);
  // (Kept as the last link only once the player shows its picture: a stream that never starts is not reused.)
  const keep = M.HK.takeStreamStarted(); const before = (globalThis.__saved ?? []).length; const noted0 = (globalThis.__noted ?? []).length; keep?.();
  await new Promise((res) => setTimeout(res, 20));
  ok('… and its torrent noted as the one to go on in, only then too', noted0 === 0 && JSON.stringify(globalThis.__noted) === JSON.stringify([[2, H(20)]]), globalThis.__noted);
  ok('the last link is kept when the player starts, not when the stream is chosen', before === 0 && typeof keep === 'function' && globalThis.__saved?.[0] === H(20) && M.HK.takeStreamStarted() === null, [before, globalThis.__saved]);
  const st = globalThis.__starts.at(-1);
  ok('the start screen says where the link comes from, and the player takes it over', st.lines.some((l) => l.startsWith('streamDebridLink') && l.includes('TORBOX')) && pl[2].start === st && !st.closed, st.lines);
  a = svc('torbox', { holds: [H(21)], links: { [H(21)]: { code: 'unauthorized' } } }); globalThis.__services = [a]; globalThis.__toasts = [];
  wt = w(); await M.play(wt, item(H(21)), globalThis.__prefs, { auto: false, session: null });
  ok('a refused key: said, the start closed, peer to peer instead', globalThis.__toasts[0]?.[0] === 'msg:TORBOX:unauthorized' && globalThis.__toasts[0][1] === 'error' && globalThis.__starts.at(-1).closed && wt.torrents.length === 1 && globalThis.__players.length === 0, globalThis.__toasts);
  a = svc('torbox', { links: { [H(22)]: { code: 'still-downloading' } } }); globalThis.__services = [a]; globalThis.__toasts = [];
  wt = w(); await M.play(wt, item(H(22)), globalThis.__prefs, { auto: false, session: null });
  ok('not cached: peer to peer, nothing said, nothing asked of the service', wt.torrents.length === 1 && a.plays.length === 0 && !globalThis.__toasts.length && globalThis.__players.length === 0);
  globalThis.__prefs = { streamDebridCached: false }; a = svc('torbox', { holds: [H(23)] }); globalThis.__services = [a]; const starts = globalThis.__starts.length;
  wt = w(); await M.play(wt, item(H(23), { torbox: true }), globalThis.__prefs, { auto: false, session: null });
  ok('the setting off: peer to peer at once, no start screen, the service not asked', wt.torrents.length === 1 && a.plays.length === 0 && a.checks.length === 0 && globalThis.__starts.length === starts);
  globalThis.__prefs = { streamDebridCached: true }; globalThis.__services = [];
  wt = w(); await M.play(wt, item(H(24), { torbox: true }), globalThis.__prefs, { auto: false, session: null });
  ok('no service with a key: peer to peer', wt.torrents.length === 1 && globalThis.__starts.length === starts);

  // ---------- already downloaded ----------
  globalThis.__local = []; a = svc('torbox', { holds: [H(25)] }); globalThis.__services = [a];
  const task = (h, state, o = {}) => ({ id: 'x' + h.slice(-2), state, done: state === 'done' ? 10 : 5, total: 10, source: { magnet: 'magnet:?xt=urn:btih:' + h }, files: [{ index: 0, path: 'a/Show.S01E01.mkv', priority: 1 }, { index: 3, path: 'a/Show.S01E02.mkv', priority: 1 }], meta: { season: 1, episode: 2, ...o } });
  globalThis.__tasks = [task(H(25), 'done', { fileIdx: 3 })];
  wt = w(); await M.play(wt, { ...item(H(25)), fileIdx: 3 }, globalThis.__prefs, { auto: false, session: null });
  ok('a stream already downloaded: its file from the disk, no service, no peer', globalThis.__local.length === 1 && globalThis.__local[0][1] === 3 && a.checks.length === 0 && wt.torrents.length === 0, globalThis.__local.map((x) => x[1]));
  globalThis.__tasks = [task(H(25), 'downloading', { fileIdx: 3 })];
  wt = w(); await M.play(wt, { ...item(H(25)), fileIdx: 3 }, globalThis.__prefs, { auto: false, session: null });
  ok('… one still downloading: played as before (through the service)', globalThis.__local.length === 1 && globalThis.__players.length === 1, globalThis.__players.length);
  globalThis.__players = []; globalThis.__tasks = [];

  // ---------- the list ----------
  a = svc('torbox'); globalThis.__services = [a];
  const l2 = [{ infoHash: H(30), cached: { torbox: true } }];
  await R.prepareTop(l2); await R.prepareTop(l2);
  ok('the list prepares once for the same streams', a.plays.length === 1, a.plays.length);

  // ---------- limits ----------
  a = svc('premiumize'); const many = Array.from({ length: 12 }, (_, i) => ({ infoHash: H(100 + i), cached: { premiumize: true } }));
  for (let i = 0; i < 12; i += 2) await P.prepareCached(many.slice(i, i + 2), [a], undefined, sig());
  ok('at most six preparations a minute (with those above)', a.plays.length < 12 && a.plays.length <= 6, a.plays.length);


  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
