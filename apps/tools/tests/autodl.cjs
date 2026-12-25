// Downloads picked without the user, with stand-in services and no network (src/streams/autoDownload.ts,
// src/downloads/viaDebrid.ts, src/tv/auto.ts): the candidates scored, capped at the wanted height, files under 10 MB,
// samples and untrusted ones left out; the services asked once in a batch; up to eight cached ones tried through
// debrid (a failing one passed for the next), a direct link its add-on marks cached taken as it is; then up to four
// torrents with seeders, only when torrents are allowed; a cached hash downloaded as the episode's one file
// (an HTTP task with the service kept), not cached → null (the magnet then); a followed series' new episode added
// through debrid as one file, or as a torrent with its file when nothing is cached. A stream's own task found (by
// hash and file, by hash and episode for a whole pack, by address; a failed one never; one done before one running)
// for the stream list's tags and for playing from the disk.
// An anime rule set to «cached only» (src/anime/auto.ts grab): the services asked, a cached one fetched, never a torrent.
const path = require('node:path'); const esb = require('esbuild'); const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const DEBRID = `export const magnetFromHash = (h) => 'magnet:?xt=urn:btih:' + h; export const debridServices = async () => globalThis.__services; export const debridOn = () => true; export const debridMessage = (s, r) => s + ':' + r.code; export const DEBRID_NAMES = {};`;
const STUBS = {
  debrid: DEBRID, 'debrid/index': DEBRID,
  'debrid/prepare': `export const preparedLink = async () => null; export const dropPrepared = () => {}; export const preparationSignature = () => ''; export const prepareCached = async () => {};`,
  'streams/pick': `export const pickPrefs = () => ({ streamDebridCached: true });`,
  engine: `export const getEngine = () => ({ list: async () => globalThis.__tasks ?? [], add: async (o) => { if (globalThis.__addFails) throw new Error('no'); globalThis.__added.push(o); return { id: 't' + globalThis.__added.length, ...o }; } });`,
  'ui/dom': `export const toast = (m) => globalThis.__toasts.push(m);`,
  i18n: `export const t = (k, v) => k + (v ? JSON.stringify(v) : '');`,
  settings: `export const getSettings = () => ({ addons: ['debrid'] }); export const updateSettings = () => {};`,
  'debrid/transfers': `export const sendToDebrid = async () => ({ kind: 'cloud', name: 'x' });`, 'views/pickFiles': `export const torrentFiles = async () => null;`,
  'anime/providers': `export const magnetOf = (r) => 'magnet:?xt=urn:btih:' + r.hash; export const buildQuery = async () => ({}); export const searchAll = async () => []; export const rank = (x) => x; export const byWorth = (x) => x; export const bluRayFirstOn = () => false;`,
  anilist: `export const titlesOf = () => [];`, http: `export const request = async () => { throw new Error('no network in tests'); };`,
  'downloads/layoutRuntime': `export const dirForMeta = async () => '/dl/Show';`,
  'tv/torrentio': `export const tvPrefs = () => ({ quality: '1080', debrid: true });`,
  'tv/cinemeta': `export const meta = async () => globalThis.__meta; export const aired = (v) => !v.future;`,
  'tv/library': `export const follows = () => globalThis.__follows; export const followOf = (id) => globalThis.__follows.find((x) => x.id === id); export const saveFollow = (f) => { globalThis.__follows = globalThis.__follows.map((x) => x.id === f.id ? f : x); };`,
  'streams/gather': `export const gather = async (t) => ({ done: Promise.resolve(), items: () => (globalThis.__streams[t.episode] ?? []).map((x) => ({ ...x, cached: { ...(x.cached || {}) } })) });`,
};
const stubPlugin = { name: 'stubs', setup(b) {
  b.onResolve({ filter: /^\.\.?\// }, (a) => { const rel = path.relative(SRC, path.resolve(a.resolveDir, a.path)).replace(/\\/g, '/').replace(/\.ts$/, ''); return STUBS[rel] !== undefined ? { path: rel, namespace: 'stub' } : undefined; });
  b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'js' }));
} };
const MB = 1024 * 1024; const H = (n) => n.toString(16).padStart(40, '0');
const svc = (id, o = {}) => { const d = { id, name: id.toUpperCase(), plays: [], checks: [],
  async cacheCheck(hs) { d.checks.push(hs); const out = {}; for (const h of hs) out[h] = (o.holds ?? []).includes(h); return { ok: true, data: out }; },
  async playableUrl(magnet, fileIdx, signal, hint) { const h = /btih:([0-9a-f]+)/.exec(magnet)[1]; d.plays.push({ h, fileIdx, hint }); const x = (o.links ?? {})[h] ?? { url: `https://${id}.example/${h}.mkv`, name: `Show.S01E0${hint?.episode ?? 0}.mkv`, size: 900 * MB }; return x.code ? { ok: false, code: x.code, status: 0 } : { ok: true, data: x }; } }; return d; };
let n = 0; const it = (o) => ({ key: `k${n++}`, sourceId: 'a', sourceName: 'Src', sourceKind: 'addon', resolution: 1080, size: 900 * MB, cached: {}, seeders: 50, ...o, release: { title: o.name ?? 'Rel', hash: o.infoHash ?? '', provider: 'Src', fileIdx: o.fileIdx, url: o.url } });

(async () => {
  const out = await esb.build({ stdin: { contents: `export * as A from './streams/autoDownload'; export * as V from './downloads/viaDebrid'; export * as T from './tv/auto'; export * as L from './streams/localFirst'; export * as AN from './anime/auto';`, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, plugins: [stubPlugin], logLevel: 'error' });
  const { A, V, T, L, AN } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
  globalThis.__added = []; globalThis.__toasts = []; globalThis.window = globalThis;

  // ---------- the pick ----------
  let a = svc('torbox', { holds: [H(2), H(3)] });
  const items = [
    it({ name: 'Show 2160p', infoHash: H(1), resolution: 2160 }), it({ name: 'Show 1080p sample', infoHash: H(9), filename: 'sample.mkv' }), it({ name: 'Show tiny', infoHash: H(8), size: 4 * MB }),
    it({ name: 'Show 720p', infoHash: H(2), resolution: 720 }), it({ name: 'Show 1080p', infoHash: H(3) }), it({ name: 'Show 1080p seeded', infoHash: H(4), seeders: 300 }),
  ];
  let r = await A.resolveBestDownload(items, { allowP2p: true, maxHeight: 1080, hint: { season: 1, episode: 2 }, services: [a] });
  ok('cached first, the better scored of them (1080p over 720p); above the height, samples and small files left out', r?.kind === 'debrid' && r.stream.infoHash === H(3) && r.link.url === `https://torbox.example/${H(3)}.mkv` && a.plays[0].hint.episode === 2, r && { kind: r.kind, h: r.stream.infoHash });
  ok('the service asked once, in one batch, never about the left-out ones', a.checks.length === 1 && !a.checks[0].includes(H(1)) && !a.checks[0].includes(H(9)) && !a.checks[0].includes(H(8)) && a.checks[0].length === 3, a.checks);
  a = svc('torbox', { holds: [H(2), H(3)], links: { [H(3)]: { code: 'unauthorized' } } });
  r = await A.resolveBestDownload(items.map((x) => ({ ...x, cached: {} })), { allowP2p: true, maxHeight: 1080, services: [a] });
  ok('a cached one failing: the next cached one tried', r?.kind === 'debrid' && r.stream.infoHash === H(2) && a.plays.length === 2, r && r.stream.infoHash);
  a = svc('torbox', { holds: [] });
  r = await A.resolveBestDownload(items.map((x) => ({ ...x, cached: {} })), { allowP2p: true, maxHeight: 1080, services: [a] });
  ok('nothing cached: the best seeded torrent, with up to three more behind it', r?.kind === 'p2p' && r.stream.infoHash === H(4) && r.others.length === 2 && a.plays.length === 0, r && [r.kind, r.stream.infoHash, r.others.length]);
  ok('nothing cached, torrents not allowed: nothing', (await A.resolveBestDownload(items.map((x) => ({ ...x, cached: {} })), { allowP2p: false, services: [a] })) === null);
  const zero = [it({ name: 'dead', infoHash: H(5), seeders: 0 })];
  ok('a torrent with no seeders is never taken', (await A.resolveBestDownload(zero, { allowP2p: true, services: [] })) === null);
  const direct = [it({ name: '[RD+] Show 1080p', url: 'https://addon.example/rd/x.mkv' }), it({ name: 'Show', infoHash: H(6) })];
  r = await A.resolveBestDownload(direct, { allowP2p: true, services: [] });
  ok('a direct link its add-on marks cached ([RD+]) taken as it is', r?.kind === 'direct' && r.stream.url === 'https://addon.example/rd/x.mkv');
  const many = Array.from({ length: 12 }, (_, i) => it({ name: `c${i}`, infoHash: H(200 + i) }));
  a = svc('torbox', { holds: many.map((x) => x.infoHash), links: Object.fromEntries(many.map((x) => [x.infoHash, { code: 'still-downloading' }])) });
  r = await A.resolveBestDownload(many, { allowP2p: false, services: [a] });
  ok('eight cached tries at most', r === null && a.plays.length === 8, a.plays.length);
  { // (A season pack with no file named, the most seeded, for one episode: never the whole pack by torrent.)
    const pk = { ...it({ name: 'Show S01 1080p', infoHash: H(32), seeders: 900 }) }; pk.release = { ...pk.release, type: 'batch' };
    const pf = { ...it({ name: 'Show S01 1080p', infoHash: H(34), seeders: 800, fileIdx: 3 }) }; pf.release = { ...pf.release, type: 'batch' };
    const rows = [pk, pf, it({ name: 'Show S01E02 1080p', infoHash: H(33), seeders: 20 })];
    const tv = await A.resolveBestDownload(rows, { allowP2p: true, noWholePacks: true, services: [] });
    ok('one episode wanted: a pack with no file named not fetched whole by torrent (a pack with the file named, or the episode\'s own, is)', tv?.kind === 'p2p' && tv.stream.infoHash === H(34) && tv.others.every((x) => x.infoHash !== H(32)), tv && [tv.stream.infoHash, tv.others.map((x) => x.infoHash)]);
    ok('… unless not asked (the anime rules pick a batch\'s file themselves)', (await A.resolveBestDownload(rows, { allowP2p: true, services: [] }))?.stream.infoHash === H(32));
  }
  ok('a rule\'s own order kept when asked (not the score\'s)', (await A.resolveBestDownload([it({ name: 'a 720p', infoHash: H(30), resolution: 720 }), it({ name: 'b 2160p', infoHash: H(31), resolution: 2160 })], { allowP2p: true, ordered: true, services: [] }))?.stream.infoHash === H(30));

  // ---------- one file through debrid ----------
  a = svc('realdebrid', { holds: [H(40)] }); globalThis.__services = [a]; globalThis.__added = [];
  let tk = await V.addViaDebrid({ infoHash: H(40), fileIdx: 4 }, { hint: { season: 1, episode: 5 }, meta: { imdbId: 'tt1', episode: 5 }, dir: '/dl/Show' });
  ok('cached: the episode\'s file added as an HTTP download, the service kept on it', tk && globalThis.__added.length === 1 && globalThis.__added[0].source.url === `https://realdebrid.example/${H(40)}.mkv` && globalThis.__added[0].name === 'Show.S01E05.mkv' && globalThis.__added[0].meta.debrid === 'realdebrid' && globalThis.__added[0].meta.imdbId === 'tt1' && globalThis.__added[0].dir === '/dl/Show' && a.plays[0].fileIdx === 4, globalThis.__added[0]);
  tk = await V.addViaDebrid({ infoHash: H(41) }, { hint: { season: 1, episode: 6 } });
  ok('not cached: null, nothing added (the caller adds the magnet)', tk === null && globalThis.__added.length === 1 && a.plays.length === 1);
  globalThis.__services = [];
  ok('no service: null', (await V.addViaDebrid({ infoHash: H(40) }, {})) === null);

  // ---------- a followed series ----------
  globalThis.__meta = { id: 'tt9', name: 'Show', poster: 'p.jpg', videos: [{ id: 'tt9:1:1', season: 1, episode: 1 }, { id: 'tt9:1:2', season: 1, episode: 2 }, { id: 'tt9:1:3', season: 1, episode: 3, future: true }] };
  globalThis.__follows = [{ id: 'tt9', name: 'Show', season: 1, episode: 1, quality: '1080', enabled: true }];
  globalThis.__streams = { 1: [it({ name: 'Show S01E01 1080p', infoHash: H(50), fileIdx: 1 })], 2: [it({ name: 'Show S01E02 1080p', infoHash: H(51), fileIdx: 2 })] };
  a = svc('torbox', { holds: [H(50)] }); globalThis.__services = [a]; globalThis.__added = [];
  const got = await T.checkFollows(true);
  const e1 = globalThis.__added.find((x) => x.meta.episode === 1); const e2 = globalThis.__added.find((x) => x.meta.episode === 2);
  ok('a followed series: the cached episode through debrid as one file', got === 2 && e1?.source.url === `https://torbox.example/${H(50)}.mkv` && e1.meta.debrid === 'torbox' && e1.meta.episode === 1 && e1.meta.imdbId === 'tt9', e1);
  ok('… the uncached one as a torrent with only its file', e2?.source.magnet === `magnet:?xt=urn:btih:${H(51)}` && e2.files?.[0] === 2 && e2.meta.episode === 2, e2);
  ok('… the next episode to look for moved past them (not yet aired: waits)', globalThis.__follows[0].episode === 3, globalThis.__follows[0]);
  const F0 = globalThis.__follows[0];
  ok('… the status kept: two fetched (two at a time), the last named, checked now, no error', F0.grabbed === 2 && /^S1E[12]$/.test(F0.lastGrabbed) && F0.grabbedKeys.length === 2 && Date.now() - F0.lastCheckedAt < 5000 && !F0.lastError, F0);

  // ---------- the runner: a miss does not stop the rest; stop rules ----------
  const vids = (k) => Array.from({ length: k }, (_, i) => ({ id: `tt8:1:${i + 1}`, season: 1, episode: i + 1 }));
  globalThis.__meta = { id: 'tt8', name: 'Other', videos: [...vids(5), { id: 'tt8:2:1', season: 2, episode: 1, released: new Date(Date.now() + 864e5 * 3).toISOString(), future: true }] };
  globalThis.__streams = Object.fromEntries([1, 2, 4, 5].map((e) => [e, [it({ name: `Other S01E0${e} 1080p`, infoHash: H(70 + e) })]]));
  globalThis.__services = []; globalThis.__added = []; globalThis.__follows = [{ id: 'tt8', name: 'Other', season: 1, episode: 1, quality: '1080', enabled: true }];
  await T.checkFollows(true);
  let F = globalThis.__follows[0];
  ok('a missing episode (E3) does not stop the others: E1, E2, E4, E5 added', globalThis.__added.map((x) => x.meta.episode).sort().join() === '1,2,4,5', globalThis.__added.map((x) => x.meta.episode));
  ok('… the cursor stays at the missing one; the next air date kept', F.season === 1 && F.episode === 3 && F.grabbed === 4 && F.nextAir > Date.now(), F);
  globalThis.__added = []; await T.checkFollows(true);
  ok('… checked again: only E3 asked, nothing added twice, «no sources found» kept', globalThis.__added.length === 0 && globalThis.__follows[0].lastError === 'none', globalThis.__follows[0]);
  globalThis.__streams[3] = [it({ name: 'Other S01E03 1080p', infoHash: H(73) })]; globalThis.__added = []; await T.checkFollows(true);
  ok('… out at last: added, the cursor past the season so far, the error cleared', globalThis.__added.length === 1 && globalThis.__follows[0].episode === 6 && !globalThis.__follows[0].lastError, globalThis.__follows[0]);
  globalThis.__added = []; globalThis.__follows = [{ id: 'tt8', name: 'Other', season: 1, episode: 1, quality: '1080', enabled: true, stop: { kind: 'count', value: 2 }, grabbed: 7 }];
  await T.checkFollows(true); F = globalThis.__follows[0];
  ok('a count rule: two more fetched (counted from the 7 before), then the limit', globalThis.__added.length === 2 && F.grabbed === 9 && F.stop.from === 7, F);
  globalThis.__added = []; await T.checkFollows(true);
  ok('… nothing more once reached', globalThis.__added.length === 0);
  globalThis.__added = []; globalThis.__follows = [{ id: 'tt8', name: 'Other', season: 1, episode: 4, quality: '1080', enabled: true, allowP2p: false }];
  await T.checkFollows(true);
  ok('torrents not allowed and nothing cached: nothing added, «no sources found»', globalThis.__added.length === 0 && globalThis.__follows[0].lastError === 'none');
  globalThis.__added = []; globalThis.__follows = [{ id: 'tt8', name: 'Other', season: 1, episode: 1, quality: '1080', enabled: true }];
  globalThis.__tasks = [{ id: 'had', state: 'done', done: 1, total: 1, files: [], source: {}, meta: { imdbId: 'tt8', season: 1, episode: 1 } }];
  await T.checkFollows(true); globalThis.__tasks = [];
  ok('an episode already among the downloads is not fetched again', !globalThis.__added.some((x) => x.meta.episode === 1) && globalThis.__added.length === 4, globalThis.__added.map((x) => x.meta.episode));

  // ---------- a stream's own download ----------
  const tk2 = (id, state, o = {}) => ({ id, state, done: state === 'done' ? 10 : 4, total: 10, source: o.url ? { url: o.url } : { magnet: `magnet:?xt=urn:btih:${o.hash ?? H(60)}` }, files: o.files ?? [{ index: 0, path: 'x/E01.mkv', priority: 1 }, { index: 1, path: 'x/E02.mkv', priority: 1 }], meta: o.meta ?? {} });
  const ts = [tk2('run', 'downloading', { meta: { fileIdx: 1, season: 1, episode: 2 } }), tk2('ok', 'done', { meta: { fileIdx: 1, season: 1, episode: 2 } }), tk2('bad', 'failed', { hash: H(61), meta: { fileIdx: 0 } }),
    tk2('deb', 'done', { url: 'https://torbox.example/f.mkv', files: [{ index: 0, path: 'Show.S01E05.mkv', priority: 1 }], meta: { hash: H(62), debrid: 'torbox', season: 1, episode: 5 } }), tk2('web', 'queued', { url: 'https://cdn.test/v.mp4' })];
  ok('by hash and file: the done one before the running one', L.taskOfStream(ts, { infoHash: H(60).toUpperCase(), fileIdx: 1 })?.id === 'ok' && L.completedFor(ts, { infoHash: H(60), fileIdx: 1 })?.fileIndex === 1);
  ok('a failed download is not the stream\'s', L.taskOfStream(ts, { infoHash: H(61), fileIdx: 0 }) === null);
  ok('a download made through debrid keeps the hash: found, its one file played', L.completedFor(ts, { infoHash: H(62) }, { season: 1, episode: 5 })?.task.id === 'deb' && L.completedFor(ts, { infoHash: H(62) }, { season: 1, episode: 5 }).fileIndex === 0 && L.taskOfStream(ts, { infoHash: H(62) }, { season: 1, episode: 6 }) === null);
  ok('by address: queued, not done', L.streamDl(ts, { url: 'https://cdn.test/v.mp4' }).kind === 'queued' && L.completedFor(ts, { url: 'https://cdn.test/v.mp4' }) === null && L.streamDl(ts, { url: 'https://other.test/' }).kind === 'none');
  ok('the row\'s state and percent', L.streamDl([ts[0]], { infoHash: H(60), fileIdx: 1 }).kind === 'downloading' && L.streamDl([ts[0]], { infoHash: H(60), fileIdx: 1 }).pct === 40);

  // ---------- an anime rule's source (D10): cached only, or torrents too ----------
  { const rel = (h, o = {}) => ({ title: `[Grp] Show - 03 [1080p] ${h}`, link: '', hash: H(h), size: 900 * MB, seeders: 40, leechers: 0, downloads: 0, accuracy: 'high', provider: 'Site', resolution: '1080p', ...o });
    const show = { id: 7, title: 'Show', cover: '' };
    let tb = svc('torbox', { holds: [H(21)] }); globalThis.__services = [tb]; globalThis.__added = [];
    let got = await AN.grab(show, [rel(20), rel(21)], 3, { allowP2p: false });
    ok('anime cached only: the services asked even with «send to debrid» off, the cached one fetched as its one file', got === true && tb.checks.length === 1 && globalThis.__added.length === 1 && globalThis.__added[0].meta.debrid === 'torbox' && globalThis.__added[0].meta.episode === 3 && tb.plays[0].hint.episode === 3, { got, checks: tb.checks, added: globalThis.__added });
    tb = svc('torbox', { holds: [] }); globalThis.__services = [tb]; globalThis.__added = [];
    got = await AN.grab(show, [rel(20), rel(21)], 3, { allowP2p: false });
    ok('anime cached only, nothing cached: nothing added (tried again next time), no torrent', got === false && !globalThis.__added.length && tb.checks.length === 1, { got, added: globalThis.__added });
    tb = svc('torbox', { holds: [H(21)] }); globalThis.__services = [tb];
    await AN.grab(show, [rel(20)], 3, {}).catch(() => false);
    ok('anime torrents too, «send to debrid» off: the services not asked (as before)', tb.checks.length === 0, tb.checks);
  }

  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
