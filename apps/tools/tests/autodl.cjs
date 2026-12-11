// Downloads picked without the user, with stand-in services and no network (src/streams/autoDownload.ts,
// src/downloads/viaDebrid.ts, src/tv/auto.ts): the candidates scored, capped at the wanted height, files under 10 MB,
// samples and untrusted ones left out; the services asked once in a batch; up to eight cached ones tried through
// debrid (a failing one passed for the next), a direct link its add-on marks cached taken as it is; then up to four
// torrents with seeders, only when torrents are allowed; a cached hash downloaded as the episode's one file
// (an HTTP task with the service kept), not cached → null (the magnet then); a followed series' new episode added
// through debrid as one file, or as a torrent with its file when nothing is cached.
const path = require('node:path'); const esb = require('esbuild'); const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const DEBRID = `export const magnetFromHash = (h) => 'magnet:?xt=urn:btih:' + h; export const debridServices = async () => globalThis.__services; export const debridOn = () => true; export const debridMessage = (s, r) => s + ':' + r.code; export const DEBRID_NAMES = {};`;
const STUBS = {
  debrid: DEBRID, 'debrid/index': DEBRID,
  'debrid/prepare': `export const preparedLink = async () => null; export const dropPrepared = () => {}; export const preparationSignature = () => ''; export const prepareCached = async () => {};`,
  'streams/pick': `export const pickPrefs = () => ({ streamDebridCached: true });`,
  engine: `export const getEngine = () => ({ add: async (o) => { globalThis.__added.push(o); return { id: 't' + globalThis.__added.length, ...o }; } });`,
  'ui/dom': `export const toast = (m) => globalThis.__toasts.push(m);`,
  i18n: `export const t = (k, v) => k + (v ? JSON.stringify(v) : '');`,
  settings: `export const getSettings = () => ({ addons: ['debrid'] });`,
  'anime/providers': `export const magnetOf = (r) => 'magnet:?xt=urn:btih:' + r.hash;`,
  'downloads/layoutRuntime': `export const dirForMeta = async () => '/dl/Show';`,
  'tv/torrentio': `export const tvPrefs = () => ({ quality: '1080', debrid: true });`,
  'tv/cinemeta': `export const meta = async () => globalThis.__meta; export const aired = (v) => !v.future;`,
  'tv/library': `export const follows = () => globalThis.__follows; export const saveFollow = (f) => { globalThis.__follows = globalThis.__follows.map((x) => x.id === f.id ? f : x); };`,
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
  const out = await esb.build({ stdin: { contents: `export * as A from './streams/autoDownload'; export * as V from './downloads/viaDebrid'; export * as T from './tv/auto';`, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, plugins: [stubPlugin], logLevel: 'error' });
  const { A, V, T } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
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
  const [e1, e2] = globalThis.__added;
  ok('a followed series: the cached episode through debrid as one file', got === 2 && e1?.source.url === `https://torbox.example/${H(50)}.mkv` && e1.meta.debrid === 'torbox' && e1.meta.episode === 1 && e1.meta.imdbId === 'tt9', e1);
  ok('… the uncached one as a torrent with only its file', e2?.source.magnet === `magnet:?xt=urn:btih:${H(51)}` && e2.files?.[0] === 2 && e2.meta.episode === 2, e2);
  ok('… the next episode to look for moved past them (not yet aired: waits)', globalThis.__follows[0].episode === 3, globalThis.__follows[0]);

  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
