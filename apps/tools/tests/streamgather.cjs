// Stream gathering (src/streams/gather.ts, parse.ts, filters.ts) with fakes only — every request is answered here,
// nothing leaves this machine. Checked: the id a film and an episode are asked by and how it is written in the
// address (the manifest's query kept); which sources are asked (stream types and id prefixes, case-sensitive; a
// subtitles-only or switched-off add-on not; the «Ask for streams from» setting; plugins only for their types, one
// with no metadata id shown failing with why); all asked at once, each answer its own group as it comes, in the
// user's order with the built-in torrents first and plugins last in the order they answered; a failed source a
// group with its reason; copies merged inside a group (not across); every field and hint of an entry (proxy request
// headers with Range dropped, file name and size, hash, binge group); quality, size and codec read from the text and
// the size badge; the list choices (order, lowest quality, how many, per quality, size range, codecs); a search
// joined, reused for fifteen minutes, dropped when empty, twelve at most, started over when refreshed; the debrid
// cache checks beside it (none without a key; TorBox asked in batches of 25, at most once per 1.5 s, each hash once;
// answers on the streams of a partial list without a redraw of the groups; stopped when the list closes; a failure
// silent; the account's own library (src/streams/library.ts) matched to the title and counted as cached).
const path = require('node:path'); const nodeCrypto = require('node:crypto'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const STUBS = {
  db: `const store = globalThis.__store; const files = globalThis.__files; export const db = { getMeta: async (k) => store[k], setMeta: async (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); }, putFile: async (k, b) => { files[k] = await b.text(); }, getFile: async (k) => (k in files ? new Blob([files[k]]) : undefined), deleteFile: async (k) => { delete files[k]; } };`,
  http: `export const request = (u, i) => globalThis.__net(u, i || {}); export const addonFetch = () => async () => { throw new Error('no'); };`,
  'storage/recovery': `export const setItemWithRecovery = (k, v) => globalThis.localStorage?.setItem(k, v);`,
  settings: `const s = globalThis.__settings; export const getSettings = () => s; export const updateSettings = (p) => Object.assign(s, p);`,
  native: `export const nativePlatform = () => 'android'; export const ktPlugin = () => null; export const listen = () => {}; export const openExternal = () => {};`,
  addons: `export const loadIndex = async () => ({ addons: globalThis.__ix ?? [] }); export const installed = (id) => (globalThis.__inst ?? []).includes(id); export const needsApp = (e) => e.minApp === '99'; export const addonSettings = (e) => ({ ...(globalThis.__settings.addonSettings[e.id] ?? {}) });`,
  // (The torrent sites a title's page asks — streams/sites.ts —: what each answers is the test's.)
  'addons/search': `export const askSource = async (a, q, ctx) => globalThis.__ask(a, q, ctx);`,
  anilist: `export const idsOf = () => ({}); export const titlesOf = () => []; export const episodeArt = async () => new Map();`,
  'anime/cryptojs': `export const CryptoJS = {};`, 'anime/tsjs': `export const toJs = async (s) => s;`,
  'anime/pluginHost': `export const callPlugin = (c) => globalThis.__call(c);`,
};
const stubPlugin = { name: 'stubs', setup(b) {
  b.onResolve({ filter: /^\.\.?\// }, (a) => { const rel = path.relative(SRC, path.resolve(a.resolveDir, a.path)).replace(/\\/g, '/').replace(/\.ts$/, ''); return STUBS[rel] !== undefined ? { path: rel, namespace: 'stub' } : undefined; });
  b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'js' }));
} };
globalThis.__store = {}; globalThis.__files = {}; globalThis.__settings = { animeRepos: [], addonSettings: {}, addons: [], pluginScope: 'all', pluginTmdbKey: '' };
const ls = {}; globalThis.localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } };
globalThis.window = globalThis; globalThis.location = { hostname: 'app.example.test' };

// ---------- the fake sources ----------
const HASH = (c) => c.repeat(40);
const asked = []; let inFlight = 0; let maxInFlight = 0; const delay = {}; const fail = {};
const answers = {
  alpha: [
    { name: 'Alpha 1080p', title: 'Show.S01E02.1080p.WEB-DL.x265\n👤 12 💾 1.5 GB', infoHash: HASH('a'), fileIdx: 2, behaviorHints: { bingeGroup: 'alpha-1080', filename: 'Show.S01E02.1080p.mkv', videoSize: 1610612736, videoHash: 'abc123', proxyHeaders: { request: { Referer: ' https://ref.example.test/ ', Range: 'bytes=0-', ' ': 'x', Empty: ' ' }, response: { 'X-R': '1' } } } },
    { name: 'Alpha dup', title: 'same hash, same file — replaces the first', infoHash: HASH('A'), fileIdx: 2 },
    { name: 'Alpha 720', description: 'Show 720p H.264 700 MB', url: 'https://cdn.alpha.example.test/720.mp4' },
    { name: 'Alpha nothing', title: 'no address of any kind' },
    { name: 'Alpha yt', ytId: ' abc ', type: ' YouTube ' },
    { name: 'Alpha ext', externalUrl: 'https://watch.example.test/page' },
    { name: 'Alpha magnet', url: 'magnet:?xt=urn:btih:' + HASH('c') + '&dn=x', title: 'From a magnet 2160p HDR' },
  ],
  beta: [{ name: 'Beta 4K', title: 'Show S01E02 4K AV1 3,5 GB', url: 'https://cdn.beta.example.test/4k.mkv', behaviorHints: { notWebReady: true } }, { name: 'Alpha 1080p', title: 'the same hash as Alpha\'s, another source', infoHash: HASH('a'), fileIdx: 2 }],
  builtin: [{ name: 'Built\n1080p', title: 'Show.S01E02.1080p\n👤 50 💾 1.4 GB ⚙️ Site', infoHash: HASH('b'), fileIdx: 0, behaviorHints: { filename: 'Show.S01E02.1080p.mkv' } }],
};
const tb = []; let tbFail = false;
globalThis.__net = async (u) => {
  if (u.startsWith('https://api.torbox.app/')) { const hs = new URL(u).searchParams.getAll('hash'); tb.push({ at: Date.now(), hs }); await new Promise((r) => setTimeout(r, 5)); if (tbFail) return { status: 500, url: u, headers: {}, body: '' }; return { status: 200, url: u, headers: {}, body: JSON.stringify({ success: true, data: Object.fromEntries(hs.map((h) => [h, h === HASH('a') || h === HASH('b') || h === HASH('1') ? { hash: h } : null])) }) }; }
  if (/real-debrid|alldebrid|premiumize/.test(u)) { asked.push(u); return { status: 500, url: u, headers: {}, body: '' }; }
  asked.push(u); inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
  try {
    const host = /^https:\/\/([^/]+)/.exec(u)?.[1] ?? '';
    const key = host.startsWith('alpha') ? 'alpha' : host.startsWith('beta') ? 'beta' : host.startsWith('broken') ? 'broken' : /\/stream\/(movie|series)\//.test(u) ? 'builtin' : '';
    await new Promise((r) => setTimeout(r, delay[key] ?? 5));
    if (fail[key] === 'check') return { status: 200, url: u, headers: { 'content-type': 'text/html' }, body: '<!DOCTYPE html><html><head><title>Checking your browser</title><script>window._cf_chl_opt={cType:1};</script></head><body></body></html>' };
    if (key === 'broken' || fail[key]) return { status: 500, url: u, headers: {}, body: '' };
    return { status: 200, url: u, headers: {}, body: JSON.stringify({ streams: answers[key] ?? [] }) };
  } finally { inFlight--; }
};
let pluginCalls = 0;
globalThis.__call = async (c) => { pluginCalls++; await new Promise((r) => setTimeout(r, 30)); return { ok: true, json: JSON.stringify([{ url: `https://cdn.plug.example.test/${c.args[0]}.mp4`, name: 'Plug 1080p', title: 'Plug stream', size: '2 GB' }]), logs: [] }; };

(async () => {
  const entry = `export * as G from './streams/gather'; export * as S from './streams/parse'; export * as F from './streams/filters'; export * as V from './anime/providers'; export * as L from './streams/library'; export * as E from './debrid/episode';`;
  const out = await esb.build({ stdin: { contents: entry, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, plugins: [stubPlugin], logLevel: 'error' });
  const { G, S, F, V, L, E } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));

  // ---------- ids and addresses ----------
  ok('a film is asked by its own id; an episode by its own video id, else «id:season:episode»', S.videoIdFor('tt1', undefined, undefined) === 'tt1' && S.videoIdFor('tt1', 1, 2, 'tt1:1:2') === 'tt1:1:2' && S.videoIdFor('tt1', 1, 2, '  ') === 'tt1:1:2' && S.videoIdFor('tmdb:5', 3, 4, 'custom-ep') === 'custom-ep');
  ok('an id written as a path segment: letters, digits, - _ . ~ kept; «:», «*», spaces and UTF-8 escaped (upper-case hex)', S.encodeId('tt1:1:2') === 'tt1%3A1%3A2' && S.encodeId('a*b~c d') === 'a%2Ab~c%20d' && S.encodeId('é') === '%C3%A9', [S.encodeId('tt1:1:2'), S.encodeId('a*b~c d')]);
  ok('the stream address: base, stream/<type>/<id>.json, the manifest\'s query kept as it was', S.streamUrl({ code: 'https://alpha.example.test/cfg', query: '?k=a%2Fb' }, 'series', 'tt1:1:2') === 'https://alpha.example.test/cfg/stream/series/tt1%3A1%3A2.json?k=a%2Fb');

  // ---------- the installed sources ----------
  const man = (id, resources, extra = {}) => ({ id, name: id[0].toUpperCase() + id.slice(1), version: '1.0.0', resources, types: ['movie', 'series'], idPrefixes: ['tt'], ...extra });
  const entries = [
    V.manifestEntry(man('alpha', ['stream']), 'https://alpha.example.test/manifest.json?k=1'),
    V.manifestEntry(man('gamma', ['subtitles']), 'https://gamma.example.test/manifest.json'),
    V.manifestEntry(man('beta', [{ name: 'stream', types: ['series'], idPrefixes: ['tt'] }]), 'https://beta.example.test/manifest.json'),
    V.manifestEntry(man('delta', ['stream'], { idPrefixes: ['kitsu'] }), 'https://delta.example.test/manifest.json'),
    V.manifestEntry(man('upper', ['stream'], { idPrefixes: ['TT'] }), 'https://upper.example.test/manifest.json'),
    { ...V.manifestEntry(man('off', ['stream']), 'https://off.example.test/manifest.json'), enabled: false },
    V.manifestEntry(man('broken', ['stream']), 'https://broken.example.test/manifest.json'),
  ];
  ok('a manifest\'s stream resource types and prefixes are kept', eq(entries[2].streamRes, { types: ['series'], idPrefixes: ['tt'] }) && eq(entries[0].streamRes, { types: ['movie', 'series'], idPrefixes: ['tt'] }), entries[2].streamRes);
  const code = 'module.exports.getStreams = async () => [];'; const sha = nodeCrypto.createHash('sha256').update(code).digest('hex');
  const plugin = { id: 'plugin:https://plug.example.test/manifest.json:p1', name: 'Plug', version: '1', format: 'plugin', code: 'https://plug.example.test/p1.js', enabled: true, sha256: sha, pluginTypes: ['movie', 'tv'], manifestEnabled: true };
  const movieOnly = { ...plugin, id: 'plugin:https://plug.example.test/manifest.json:p2', name: 'Films only', pluginTypes: ['movie'] };
  globalThis.__files[`provider:${plugin.id}`] = code; globalThis.__files[`provider:${movieOnly.id}`] = code;
  await V.saveProviders([plugin, ...entries, movieOnly]);

  const ep = { kind: 'title', type: 'series', metaId: 'tt100', season: 1, episode: 2, videoId: 'tt100:1:2', tmdbId: 77 };
  let { sources, empty } = await G.sourcesFor(ep);
  ok('asked for an episode: the built-in torrents, Alpha, Beta (its streams are for series), Broken and the plugin that takes series — not the subtitles-only, catalogue-id-only, «TT», switched-off or films-only ones', eq(sources.map((x) => x.name).sort(), ['Alpha', 'Beta', 'Broken', 'Plug', 'builtin']) && empty === null, sources.map((x) => x.name));
  ok('order: built-in first, add-ons in the user\'s order, plugins last', eq([...sources].sort((a, b) => a.order - b.order).map((x) => x.name), ['builtin', 'Alpha', 'Beta', 'Broken', 'Plug']));
  ({ sources } = await G.sourcesFor({ ...ep, type: 'movie', season: undefined, episode: undefined, videoId: undefined }));
  ok('a film: Beta (series only) not asked, the films-only plugin is', !sources.some((x) => x.name === 'Beta') && sources.some((x) => x.name === 'Films only'), sources.map((x) => x.name));
  globalThis.__settings.pluginScope = 'addons'; ({ sources } = await G.sourcesFor(ep));
  ok('«Installed add-ons only»: no plugin', !sources.some((x) => x.kind === 'plugin') && sources.some((x) => x.kind === 'builtin'));
  globalThis.__settings.pluginScope = 'plugins'; ({ sources } = await G.sourcesFor(ep));
  ok('«Plugins only»: no add-on, no built-in torrents', sources.every((x) => x.kind === 'plugin'), sources.map((x) => x.kind));
  globalThis.__settings.pluginScope = 'all';
  const noTmdb = await G.sourcesFor({ ...ep, tmdbId: undefined });
  ok('a plugin that cannot be asked (no metadata id) is listed to say why', noTmdb.sources.find((x) => x.name === 'Plug')?.skip === 'no TMDB id for this title');
  {
    // (The Torrent search add-on's sites marked for a title's page: after the built-in torrents, before the add-ons;
    // one not marked, not installed or too new for the app is not asked; nor under «Plugins only», nor without a
    // name or a «tt» id to ask by.)
    const site = (id, more = {}) => ({ id, kind: 'torrent-search', name: id.toUpperCase(), version: '1', module: `torrent-search/${id}.mjs`, streams: true, ...more });
    globalThis.__ix = [site('sa'), site('sb'), site('plain', { streams: undefined }), site('gone'), site('new', { minApp: '99' })]; globalThis.__inst = ['sa', 'sb', 'plain', 'new'];
    const asked = []; globalThis.__ask = async (a, q, ctx) => { asked.push([a.id, q, ctx]); return a.id === 'sb' ? [] : [
      { title: 'Lantern.Harbor.S01E02.1080p.WEB', magnet: `magnet:?xt=urn:btih:${HASH('c')}&dn=x`, size: 9e8, seeds: 30, source: 'sa' },
      { title: 'Lantern.Harbor.S01E03.1080p.WEB', magnet: `magnet:?xt=urn:btih:${HASH('d')}&dn=x`, seeds: 30, source: 'sa' }]; };
    const named = { ...ep, name: 'Lantern Harbor' };
    let r = await G.sourcesFor(named);
    ok('sites: the marked, installed ones asked, after the built-in torrents and before the add-ons', eq([...r.sources].sort((a, b) => a.order - b.order).map((x) => x.name), ['builtin', 'SA', 'SB', 'Alpha', 'Beta', 'Broken', 'Plug']) && r.sources.find((x) => x.name === 'SA').kind === 'provider', r.sources.map((x) => `${x.name}:${x.order}`));
    const got = await r.sources.find((x) => x.name === 'SA').run();
    ok('sites: asked by the name with the IMDb id, season and episode; another episode left out', eq(asked[0].slice(0, 2), ['sa', 'Lantern Harbor']) && asked[0][2].imdb === 'tt100' && asked[0][2].season === 1 && asked[0][2].episode === 2 && got.length === 1 && got[0].infoHash === HASH('c') && got[0].sourceName === 'SA', { asked, got: got.map((x) => x.title) });
    ok('sites: an id without a name still asks by the «tt» id', (await G.sourcesFor(ep)).sources.some((x) => x.name === 'SA'));
    ok('sites: nothing to ask by (no name, not a «tt» id): not asked', !(await G.sourcesFor({ ...ep, metaId: 'mal:5', videoId: 'mal:5:1:2' })).sources.some((x) => x.name === 'SA'));
    globalThis.__settings.pluginScope = 'plugins';
    ok('sites: not under «Plugins only»', !(await G.sourcesFor(named)).sources.some((x) => x.name === 'SA'));
    globalThis.__settings.pluginScope = 'all'; globalThis.__ix = []; globalThis.__inst = [];
  }
  ok('an id no add-on serves: the built-in torrents only for a «tt» id', (await G.sourcesFor({ ...ep, metaId: 'mal:5', videoId: 'mal:5:1:2', tmdbId: undefined })).sources.every((x) => x.kind !== 'addon' && x.kind !== 'builtin'));
  await V.saveProviders([]);
  ok('nothing installed and no built-in for this id: «none»', (await G.sourcesFor({ ...ep, metaId: 'mal:5', videoId: 'mal:5:1:2' })).empty === 'none');
  await V.saveProviders([entries[3]]);
  ok('only add-ons that do not serve this id: «incompatible»', (await G.sourcesFor({ ...ep, metaId: 'mal:5', videoId: 'mal:5:1:2' })).empty === 'incompatible');
  await V.saveProviders([plugin, ...entries, movieOnly]);

  // ---------- gathering ----------
  delay.builtin = 120; delay.alpha = 10; delay.beta = 60;
  asked.length = 0; maxInFlight = 0; const states = [];
  const s = await G.gather(ep);
  s.subscribe((x) => states.push(x.groups.map((g) => `${g.name}:${g.state}`).join(',')));
  await s.done;
  ok('every source asked at once', maxInFlight >= 4, maxInFlight);
  ok('each group shown as it answers (first all loading, Alpha done before the built-in)', states[0].split(',').every((x) => x.endsWith(':loading')) && states.some((x) => /Alpha:done/.test(x) && /builtin:loading/.test(x)) && states.length >= 5, states);
  ok('the add-on asked at its address with the encoded id and its query', asked.includes('https://alpha.example.test/stream/series/tt100%3A1%3A2.json?k=1'), asked);
  ok('final order: built-in, Alpha, Beta, Broken, then the plugin', eq(s.groups.map((g) => g.name), ['builtin', 'Alpha', 'Beta', 'Broken', 'Plug']), s.groups.map((g) => g.name));
  const broken = s.groups.find((g) => g.name === 'Broken');
  ok('a failing source is a group with its reason; the others unaffected', broken.state === 'failed' && /HTTP 500/.test(broken.error) && s.groups.filter((g) => g.state === 'done').length === 4, broken);
  const alpha = s.groups.find((g) => g.name === 'Alpha').items;
  ok('kept: an address, a hash, a video id, an outside address; an entry with none of them dropped', alpha.length === 5 && !alpha.some((x) => x.name === 'Alpha nothing'), alpha.map((x) => x.name));
  ok('copies inside a group merged: the later one in the earlier one\'s place', alpha[0].name === 'Alpha dup' && alpha.filter((x) => x.infoHash === HASH('a')).length === 1);
  ok('across sources not merged (Beta keeps its copy of the same hash)', s.groups.find((g) => g.name === 'Beta').items.some((x) => x.infoHash === HASH('a')));
  const rawA = S.parseStreamEntry(answers.alpha[0], { id: 'x', name: 'Alpha', kind: 'addon' });
  ok('hints: binge group, file name, size, hash', rawA.bingeGroup === 'alpha-1080' && rawA.filename === 'Show.S01E02.1080p.mkv' && rawA.videoSize === 1610612736 && rawA.videoHash === 'abc123' && rawA.fileIdx === 2);
  ok('proxy request headers: trimmed, blanks dropped, Range removed; response headers kept; not web-ready because of them', eq(rawA.headers, { Referer: 'https://ref.example.test/' }) && eq(rawA.responseHeaders, { 'X-R': '1' }) && rawA.notWebReady === true, rawA.headers);
  ok('the headers reach the player\'s release', eq(rawA.release.headers, { Referer: 'https://ref.example.test/' }) && rawA.release.hints.filename === 'Show.S01E02.1080p.mkv');
  const yt = alpha.find((x) => x.name === 'Alpha yt'); const mg = alpha.find((x) => x.name === 'Alpha magnet'); const u720 = alpha.find((x) => x.name === 'Alpha 720');
  ok('a video id trimmed, a type lower-cased; a magnet\'s hash read from it; the description falls back to the title', yt.ytId === 'abc' && yt.type === 'youtube' && mg.infoHash === HASH('c') && !mg.url && rawA.description === rawA.title);
  ok('quality, size and codec: the size hint first, else the text (binary units, comma decimals)', rawA.resolution === 1080 && rawA.size === 1610612736 && rawA.codec === 'hevc' && u720.resolution === 720 && u720.size === 700 * 1024 ** 2 && u720.codec === 'avc' && mg.resolution === 2160 && s.groups.find((g) => g.name === 'Beta').items[0].size === Math.round(3.5 * 1024 ** 3) && s.groups.find((g) => g.name === 'Beta').items[0].codec === 'av1');
  ok('resolution as whole words: 4K, UHD, FHD, HD (not inside HDR), SD', S.resolutionOf('Film 4K') === 2160 && S.resolutionOf('uhd') === 2160 && S.resolutionOf('FHD rip') === 1080 && S.resolutionOf('HDR only') === 0 && S.resolutionOf('a HD b') === 720 && S.resolutionOf('x.SD.y') === 480 && S.resolutionOf('1440p') === 1440 && S.resolutionOf('720pp') === 0);
  ok('size in text: thousands commas, a comma decimal, a codec number before the size', S.sizeOfText('1,024.5 MB') === Math.round(1024.5 * 1024 ** 2) && S.sizeOfText('1,5 GB') === Math.round(1.5 * 1024 ** 3) && S.sizeOfText('x264.1.4GB') === Math.round(1.4 * 1024 ** 3) && S.sizeOfText('2,048 MB') === 2048 * 1024 ** 2,
    ['1,024.5 MB', '1,5 GB', 'x264.1.4GB', '2,048 MB'].map((x) => S.sizeOfText(x)));
  ok('size badge: one decimal in GB from 1 GiB, whole MB below', S.sizeBadge(1610612736) === '1.5 GB' && S.sizeBadge(700 * 1024 ** 2) === '700 MB' && S.sizeBadge(0) === '' && S.sizeOfText('0 GB') === 0);
  const built = s.groups[0].items[0];
  ok('the built-in torrents: every field read, its own release kept (seeders, site, file)', built.infoHash === HASH('b') && built.filename === 'Show.S01E02.1080p.mkv' && built.seeders === 50 && built.release.provider === 'Site' && built.release.hints.filename === 'Show.S01E02.1080p.mkv');
  const plug = s.groups.at(-1).items[0];
  ok('a plugin\'s stream, asked with the metadata id, as a stream of its group', plug.url === 'https://cdn.plug.example.test/77.mp4' && plug.sourceKind === 'plugin' && plug.size === 2e9 && plug.resolution === 1080);

  // ---------- sessions ----------
  const n0 = asked.length; const s2 = await G.gather(ep);
  ok('the same episode again: the same search, nothing asked again', s2 === s && asked.length === n0);
  const s3 = await G.gather(ep, { fresh: true }); await s3.done;
  ok('a refresh starts over (the old search cancelled)', s3 !== s && s.cancelled && asked.length > n0);
  const realNow = Date.now; Date.now = () => realNow() + 16 * 60_000;
  const s4 = await G.gather(ep); Date.now = realNow; await s4.done;
  ok('after fifteen minutes the search is made again', s4 !== s3);
  fail.alpha = true; fail.beta = true; delay.builtin = 1; answers.builtinSave = answers.builtin; answers.builtin = [];
  const film = { kind: 'title', type: 'movie', metaId: 'tt200', tmdbId: undefined };
  await V.saveProviders(entries);
  const e1 = await G.gather(film); await e1.done; const e2 = await G.gather(film);
  ok('a search that found nothing is not kept', e1 !== e2 && !e1.items().length);
  // (Refreshed while the old search found nothing yet: the old one, ending later, does not drop the new one.)
  delay.builtin = 150; const o1 = await G.gather({ ...film, metaId: 'tt250' });
  delay.builtin = 1; answers.builtin = answers.builtinSave; const o2 = await G.gather({ ...film, metaId: 'tt250' }, { fresh: true }); await o2.done; await o1.done;
  ok('a cancelled search ending after its refresh leaves the refresh kept', o1.cancelled && o2.items().length > 0 && (await G.gather({ ...film, metaId: 'tt250' })) === o2);
  // (An add-on's site that shows a check in place of its answer: said so, with the one address to open.)
  fail.alpha = 'check'; const c1 = await G.gather({ ...film, metaId: 'tt260' }, { fresh: true }); await c1.done; const ca = c1.groups.find((g) => g.name === 'Alpha' || /alpha/i.test(g.id)), cb = c1.groups.find((g) => /beta/i.test(g.id));
  ok('a check in place of an answer: the group says it, and which site to open; a plain fault has none', ca?.state === 'failed' && ca.site === 'https://alpha.example.test' && /a check before its pages/.test(ca.error) && (!cb || !cb.site), [ca, cb]);
  fail.alpha = false; fail.beta = false; answers.builtin = answers.builtinSave;
  G.clearSessions(); const many = []; for (let i = 0; i < 14; i++) { const x = await G.gather({ ...film, metaId: `tt3${String(i).padStart(2, '0')}` }); await x.done; many.push(x); }
  const again = await G.gather({ ...film, metaId: 'tt300' }); const kept = await G.gather({ ...film, metaId: 'tt313' });
  ok('twelve searches at most: the oldest goes', again !== many[0] && kept === many[13], [again === many[0], kept === many[13], many.map((x) => x.items().length).join()]);

  // ---------- what the list keeps ----------
  const mk = (r, gb, codec, i) => ({ key: `k${i}`, resolution: r, size: gb * 1024 ** 3, codec, name: `s${i}` });
  const xs = [mk(720, 1, 'avc', 0), mk(2160, 8, 'hevc', 1), mk(1080, 2, 'avc', 2), mk(1080, 4, 'av1', 3), mk(0, 0, undefined, 4), mk(1080, 3, 'avc', 5)];
  const ap = (p) => F.applyChoice(xs, F.normalizeChoice(p)).map((x) => x.name);
  ok('default: as the source gives them', eq(ap({}), ['s0', 's1', 's2', 's3', 's4', 's5']));
  ok('by quality (then size), equals in the source\'s order', eq(ap({ sort: 'quality' }), ['s1', 's3', 's5', 's2', 's0', 's4']), ap({ sort: 'quality' }));
  ok('by size', eq(ap({ sort: 'size' }), ['s1', 's3', 's5', 's2', 's0', 's4']));
  ok('lowest quality 1080p (unknown kept)', eq(ap({ minQuality: 1080 }), ['s1', 's2', 's3', 's4', 's5']));
  ok('at most 3 in all, at most 1 per quality', eq(ap({ maxResults: 3 }), ['s0', 's1', 's2']) && eq(ap({ perResolution: 1 }), ['s0', 's1', 's2', 's4']));
  ok('size range 1.5–5 GB (unknown kept)', eq(ap({ sizeMinGb: 1.5, sizeMaxGb: 5 }), ['s2', 's3', 's4', 's5']));
  ok('codecs left out', eq(ap({ codecsOut: ['hevc', 'av1'] }), ['s0', 's2', 's4', 's5']));
  ok('bad stored values fall back to the defaults', eq(F.normalizeChoice({ sort: 'weird', minQuality: 999, maxResults: -4, codecsOut: ['x', 'avc'] }), { ...F.CHOICE_DEFAULT, codecsOut: ['avc'] }));
  globalThis.__settings.streamChoice = { sort: 'quality', minQuality: 1080 };
  const sc = await G.gather(ep); await sc.done;
  ok('the choices are applied in the gathering, for every kind of source', sc !== s4 && sc.groups.find((g) => g.name === 'Alpha').items.every((x) => !x.resolution || x.resolution >= 1080) && sc.groups[0].items.length === 1 && sc.groups.find((g) => g.name === 'Alpha').items[0].resolution === 2160, sc.groups.find((g) => g.name === 'Alpha').items.map((x) => x.resolution));
  delete globalThis.__settings.streamChoice;

  // ---------- debrid cache checks ----------
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  G.clearSessions(); tb.length = 0; asked.length = 0;
  const watch = (x) => { const seen = []; const off = x.subscribe((y) => seen.push({ v: y.version, cached: y.items().filter((i) => i.cached?.torbox).length, loading: y.groups.filter((g) => g.state === 'loading').length })); return { seen, off }; };
  let nk = await G.gather(ep); let w = watch(nk); await nk.done; await wait(1700);
  ok('no debrid key: no cache check, nothing marked', tb.length === 0 && !asked.some((u) => /torbox|debrid|premiumize/.test(u)) && nk.items().every((i) => eq(i.cached, {})), tb);
  w.off();
  const PACK = Array.from({ length: 30 }, (_, i) => ({ name: `Pack ${i}`, title: `Show S01E02 1080p #${i}`, infoHash: (i + 16).toString(16).repeat(20) }));
  PACK[0].infoHash = HASH('1'); const betaSave = answers.beta; answers.beta = [...betaSave, ...PACK];
  globalThis.__ix = [{ id: 'debrid' }]; globalThis.__settings.addons = ['debrid']; globalThis.__settings.addonSettings.debrid = { torboxKey: 'tb-key', realdebridKey: 'rd-key' };
  G.clearSessions(); tb.length = 0; asked.length = 0;
  const ck = await G.gather(ep); w = watch(ck); await ck.done; await wait(1700);
  const all = new Set(ck.items().flatMap((i) => (i.infoHash ? [i.infoHash] : [])));
  const flat = tb.flatMap((x) => x.hs);
  ok('with a TorBox key: every hash asked, each once', flat.length === all.size && new Set(flat).size === flat.length, [flat.length, all.size]);
  ok('in batches of 25 at most', tb.every((x) => x.hs.length <= 25) && tb.some((x) => x.hs.length === 25), tb.map((x) => x.hs.length));
  // (Rounds are runs of requests less than 50 ms apart: fixed 50 ms buckets split one round when it straddles a bucket edge.)
  const gaps = tb.slice(1).map((x, i) => x.at - tb[i].at).filter((d) => d > 50); const rounds = tb.length ? gaps.length + 1 : 0;
  ok('at most once per 1.5 s: the first source\'s hashes at once, the rest together after the gap', tb[0].hs.length < 3 && rounds === 2 && gaps.every((d) => d >= 1490), { first: tb[0].hs.length, gaps, rounds });
  ok('Real-Debrid (its door closed) asks no cache check, only its account\'s own list', asked.filter((u) => /real-debrid/.test(u)).every((u) => /\/torrents\?limit=100$/.test(u)), asked.filter((u) => /real-debrid/.test(u)));
  const first = w.seen.find((x) => x.cached > 0);
  ok('the answer comes on a partial list (sources still loading), without a new groups version', !!first && first.loading > 0 && w.seen.some((x, i) => i > 0 && x.cached > 0 && x.v === w.seen[i - 1].v && w.seen[i - 1].cached === 0), w.seen.slice(0, 8));
  const byHash = (h) => ck.items().filter((i) => i.infoHash === h);
  ok('cached and not cached marked per service', byHash(HASH('a')).every((i) => i.cached.torbox === true) && byHash(HASH('b'))[0].cached.torbox === true && byHash(HASH('c'))[0].cached.torbox === undefined && byHash(HASH('1'))[0].cached.torbox === true && !('realdebrid' in byHash(HASH('a'))[0].cached), byHash(HASH('c'))[0].cached);
  w.off(); const n1 = tb.length; w = watch(ck); await wait(300); w.off();
  ok('the list opened again: nothing asked again', tb.length === n1, tb.length - n1);
  answers.beta = betaSave;
  // stopped when the list closes; asked again on reopening; a failure silent
  const realSvc = G.cacheHooks.services; let calls = []; let aborted = 0;
  G.cacheHooks.services = async () => [{ id: 'torbox', name: 'TorBox', cacheCheck: (hs, signal) => { calls.push(hs); return new Promise((res) => signal.addEventListener('abort', () => { aborted++; res({ ok: false, code: 'aborted', status: 0 }); })); } }];
  G.clearSessions(); const ab = await G.gather(ep); w = watch(ab); await wait(40);
  const asked1 = calls[0]?.length ?? 0; w.off(); await wait(20);
  ok('the list closed: the check in flight aborted', calls.length === 1 && aborted === 1, { calls: calls.length, aborted });
  w = watch(ab); await wait(1600);
  ok('reopened: the hashes not answered asked again', calls.length === 2 && calls[1].length >= asked1, calls.map((x) => x.length));
  ab.cancel(); await wait(10);
  ok('a cancelled search stops its checks', aborted === 2, aborted);
  for (const bad of [async () => { throw new Error('boom'); }, async () => ({ ok: false, code: 'network', status: 0 })]) {
    let told = 0; G.cacheHooks.services = async () => [{ id: 'torbox', name: 'TorBox', cacheCheck: bad }];
    G.clearSessions(); const f1 = await G.gather(ep); const off = f1.subscribe(() => told++); await f1.done; await wait(50); off();
    ok('a failed check is silent: the list whole, nothing marked', f1.groups.filter((g) => g.state === 'done').length === 3 && f1.items().length > 0 && f1.items().every((i) => eq(i.cached, {})) && told >= 5, [f1.groups.map((g) => g.state), told, f1.items().map((i) => i.cached)]);
  }
  G.cacheHooks.services = async () => { throw new Error('no services'); };
  G.clearSessions(); const f2 = await G.gather(ep); const off2 = f2.subscribe(() => undefined); await f2.done; await wait(30); off2();
  ok('the services not readable: silent too', f2.items().length > 0);
  tbFail = true; G.cacheHooks.services = realSvc; G.clearSessions(); tb.length = 0;
  const f3 = await G.gather(ep); const off3 = f3.subscribe(() => undefined); await f3.done; await wait(60); off3();
  ok('TorBox answering 500: silent, nothing marked', tb.length > 0 && f3.items().every((i) => !i.cached.torbox));
  tbFail = false; globalThis.__ix = []; globalThis.__settings.addons = []; G.clearSessions();

  // ---------- the user's debrid library (src/streams/library.ts) ----------
  const lf = (name, size = 900e6) => ({ id: name, name, size });
  const sq = { type: 'series', title: 'Red Lantern Hollow', season: 1, episode: 2 };
  const lpack = { name: 'Red.Lantern.Hollow.S01.1080p.WEB-DL', size: 3e9, files: [lf('Red.Lantern.Hollow.S01/Red.Lantern.Hollow.S01E01.1080p.mkv'), lf('Red.Lantern.Hollow.S01/Red.Lantern.Hollow.S01E02.1080p.mkv'), lf('Red.Lantern.Hollow.S01/Red.Lantern.Hollow.S01E03.1080p.mkv'), lf('Red.Lantern.Hollow.S01/sample.mkv', 9e6)] };
  ok('library: a season pack\'s file that names the episode', L.matchEntry(lpack, sq)?.name === 'Red.Lantern.Hollow.S01E02.1080p.mkv', L.matchEntry(lpack, sq));
  ok('library: another season\'s pack is not it', L.matchEntry({ ...lpack, name: 'Red.Lantern.Hollow.S02.1080p', files: lpack.files.map((x) => ({ ...x, name: x.name.replace(/S01/g, 'S02') })) }, sq) === null);
  ok('library: another show is not it', L.matchEntry({ ...lpack, name: 'Blue.Harbor.Nights.S01', files: lpack.files.map((x) => ({ ...x, name: x.name.replace(/Red\.Lantern\.Hollow/g, 'Blue.Harbor.Nights') })) }, sq) === null);
  const lplain = { name: 'Red Lantern Hollow Season 1', size: 3e9, files: [lf('Red Lantern Hollow Season 1/03.mkv'), lf('Red Lantern Hollow Season 1/01.mkv'), lf('Red Lantern Hollow Season 1/02.mkv'), lf('Red Lantern Hollow Season 1/cover.jpg', 1e5)] };
  ok('library: a season folder of plainly numbered files: the episode by its place', L.matchEntry(lplain, sq)?.name === '02.mkv' && L.matchEntry(lplain, { ...sq, episode: 5 }) === null, [L.matchEntry(lplain, sq), L.matchEntry(lplain, { ...sq, episode: 5 })]);
  const lfilm = { name: 'Paper Orchard (2019) 1080p BluRay', size: 8e9, files: [lf('Paper Orchard (2019)/extras/trailer.mkv', 2e8), lf('Paper Orchard (2019)/Paper.Orchard.2019.1080p.BluRay.mkv', 7.8e9), lf('Paper Orchard (2019)/sample.mkv', 5e7)] };
  const fq = { type: 'movie', title: 'Paper Orchard', year: 2019 };
  ok('library: a film is its largest copy, its trailer and sample left; a year more than one off is another film', L.matchEntry(lfilm, fq)?.name === 'Paper.Orchard.2019.1080p.BluRay.mkv' && L.matchEntry(lfilm, { ...fq, year: 2008 }) === null && L.matchEntry(lfilm, { ...fq, title: 'Glass Meadow' }) === null, [L.matchEntry(lfilm, fq), L.matchEntry(lfilm, { ...fq, year: 2008 })]);
  ok('library: a short title is a whole title, not a piece of another («Up» is not «Supernatural», «Lost» not «Lost in Space»); a year or season word after it is still it', L.matchEntry({ name: 'Supernatural.S01E01.720p.mkv', size: 9e8, files: [lf('Supernatural.S01E01.720p.mkv')] }, { type: 'movie', title: 'Up', year: 2009 }) === null && L.matchEntry({ name: 'Lost.in.Space.S01E01.720p.mkv', size: 9e8, files: [lf('Lost.in.Space.S01E01.720p.mkv')] }, { type: 'series', title: 'Lost', season: 1, episode: 1 }) === null && !!L.matchEntry({ name: 'Up.2009.1080p.BluRay.mkv', size: 9e8, files: [lf('Up.2009.1080p.BluRay.mkv')] }, { type: 'movie', title: 'Up', year: 2009 }) && !!L.matchEntry({ name: 'Lost.S01E01.720p.mkv', size: 9e8, files: [lf('Lost.S01E01.720p.mkv')] }, { type: 'series', title: 'Lost', season: 1, episode: 1 }));
  // (Played or downloaded: the file asked of the service by its name — a film among others, an episode known by its place.)
  const ltitled = { name: 'Red Lantern Hollow Season 1', size: 3e9, files: [lf('Red Lantern Hollow Season 1/Pilot.mkv'), lf('Red Lantern Hollow Season 1/The Return.mkv'), lf('Red Lantern Hollow Season 1/Night Falls.mkv')] };
  const tm = L.matchEntry(ltitled, sq); const nm = (x) => x.name; const sz = (x) => x.size;
  ok('library: an episode known only by its place is found again by its name (not lost to the episode hint)', !!tm && E.pickFile(ltitled.files, nm, sz, undefined, { season: 1, episode: 2 }) === null && E.pickFile(ltitled.files, nm, sz, undefined, { season: 1, episode: 2, file: tm.name })?.name.endsWith(tm.name), tm);
  const lcoll = { files: [lf('Paper Orchard Collection/Paper.Orchard.2.2021.1080p.mkv', 9e9), lf('Paper Orchard Collection/Paper.Orchard.2019.1080p.mkv', 7e9)] };
  ok('library: a film in a collection: its own file, not the largest', E.pickFile(lcoll.files, nm, sz, undefined, { season: null, episode: null, file: 'paper.orchard.2019.1080p.mkv' })?.size === 7e9 && E.pickFile(lcoll.files, nm, sz, undefined, undefined)?.size === 9e9);
  const lib = [{ id: 'realdebrid', entries: [{ ...lpack, hash: HASH('d') }, { ...lfilm, hash: HASH('e') }, { ...lplain, hash: 'nothex' }] }, { id: 'torbox', entries: [{ ...lpack, hash: HASH('d').toUpperCase() }] }];
  const li = L.libraryItems(lib, sq, { id: 'debrid:library', name: 'Library', kind: 'provider' });
  ok('library: one stream per torrent and file, held by both services, cached and in the library on each; no file index (each service numbers its own)', li.length === 1 && li[0].infoHash === HASH('d') && li[0].cached.realdebrid && li[0].cached.torbox && li[0].inLibrary.realdebrid && li[0].inLibrary.torbox && li[0].libraryFile === 'Red.Lantern.Hollow.S01E02.1080p.mkv' && li[0].fileIdx === undefined && li[0].resolution === 1080 && /btih:d{40}/.test(li[0].release.link), li);
  // (In the gathering: a source of its own, first; and every other stream whose torrent the account holds marked.)
  let listed = 0; let checked = [];
  G.cacheHooks.services = async () => [{ id: 'realdebrid', name: 'Real-Debrid', cacheCheck: async (hs) => { checked.push(...hs); return { ok: true, data: {} }; }, listLibrary: async () => { listed++; return { ok: true, data: [{ id: '1', name: 'Show.S01E02.2160p', hash: HASH('c'), size: 4e9, progress: 100, status: 'ready', files: [lf('Show.S01E02.2160p.mkv', 4e9)] }, { ...lfilm, id: '2', hash: HASH('e'), progress: 100, status: 'ready' }] }; } }];
  globalThis.__ix = [{ id: 'debrid' }]; globalThis.__settings.addons = ['debrid']; G.clearSessions();
  const lg = await G.gather({ ...ep, name: 'Show' }); const offL = lg.subscribe(() => undefined); await lg.done; await wait(1700); offL();
  const lgrp = lg.groups[0]; const mag = lg.items().filter((i) => i.infoHash === HASH('c') && i.sourceId !== 'debrid:library');
  ok('library: its own group, first, with the episode the account holds', lgrp?.id === 'debrid:library' && lgrp.state === 'done' && lgrp.items.length === 1 && lgrp.items[0].infoHash === HASH('c') && lgrp.items[0].inLibrary?.realdebrid === true, lg.groups.map((g) => [g.id, g.state, g.items.length]));
  ok('library: an add-on\'s stream of a torrent the account holds is cached and marked, not asked again', mag.length > 0 && mag.every((i) => i.cached.realdebrid === true && i.inLibrary?.realdebrid === true) && !checked.includes(HASH('c')) && checked.length > 0, [mag.map((i) => [i.cached, i.inLibrary]), checked.length]);
  ok('library: the account listed for the search, the listing shared', listed >= 1 && listed <= 2, listed);
  G.clearSessions(); const ng = await G.gather(ep); await ng.done;
  ok('library: no title name (nothing to match by): no library source', !ng.groups.some((g) => g.id === 'debrid:library'));
  G.cacheHooks.services = realSvc; globalThis.__ix = []; globalThis.__settings.addons = []; G.clearSessions();

  // ---------- anime ----------
  G.clearSessions(); asked.length = 0;
  const kit = V.manifestEntry(man('alpha', ['stream'], { idPrefixes: ['kitsu'] }), 'https://alpha.example.test/manifest.json');
  await V.saveProviders([kit]);
  const an = await G.gather({ kind: 'anime', query: { media: { id: 9, format: 'TV', episodes: 12 }, anilistId: 9, kitsuId: 44, titles: ['Show'], episode: 3, resolution: '1080', exclusions: [] } }); await an.done;
  ok('anime: an add-on asked by its catalogue id and episode, its hints kept on the release', asked[0] === 'https://alpha.example.test/stream/series/kitsu%3A44%3A3.json' && an.items().some((x) => x.url === 'https://cdn.alpha.example.test/720.mp4' && x.release.hints && x.resolution === 720) && an.items().every((x) => x.url || x.infoHash), asked);

  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
