// Subtitles from manifest add-ons (src/subs/manifestSubs.ts), with fakes only — no site is ever asked: the app's
// own modules (providers.ts, search.ts) compiled for this test with the database, the network, the settings and the
// add-on index replaced. Checked: a manifest serving subtitles (with or without streams) is taken, one serving
// none of streams, subtitles, catalogues or title data is not; the request for an episode (IMDb, and another catalogue when the add-on takes it), the video's name and size;
// its results beside an installed source's, languages as the app's codes; a broken add-on (HTTP 500, bad JSON) not
// holding the others back; the per-source switch; a subtitles-only add-on never asked for streams, and a record
// kept before (streams only) never asked for subtitles.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };

const STUBS = {
  db: `const store = globalThis.__store; export const db = { getMeta: async (k) => store[k], setMeta: async (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); }, putFile: async () => {}, deleteFile: async () => {} };`,
  http: `export const request = (u, i) => globalThis.__net(u, i || {});
    export const addonFetch = () => async (u, i) => { const r = await globalThis.__net(u, i || {}); return { ok: r.status < 300, status: r.status, text: async () => r.body, json: async () => JSON.parse(r.body) }; };`,
  'storage/recovery': `export const setItemWithRecovery = (k, v) => globalThis.localStorage?.setItem(k, v);`,
  settings: `const s = globalThis.__settings; export const getSettings = () => s; export const updateSettings = (p) => Object.assign(s, p); export const onSettingsChange = () => () => {};`,
  addons: `export const loadIndex = async () => ({ addons: [{ id: 'subs-standin', name: 'Stand-in', kind: 'subtitle-source', version: '1', module: 'subs/standin.mjs' }] });
    export const installed = () => true; export const addonSettings = () => ({});
    export const moduleUrl = async () => 'data:text/javascript,' + encodeURIComponent("export default { async search(q) { return [{ title: 'Own source E05', language: 'en', site: 'Stand-in', url: 'https://own.example.test/a.srt', episode: 5 }]; } }");`,
  anilist: `export const idsOf = () => ({}); export const titlesOf = () => []; export const episodeArt = async () => new Map();`,
  'anime/cryptojs': `export const CryptoJS = {};`, 'anime/tsjs': `export const toJs = async (s) => s;`,
};
const stubPlugin = { name: 'stubs', setup(b) {
  b.onResolve({ filter: /^\.\.?\// }, (a) => { const rel = path.relative(SRC, path.resolve(a.resolveDir, a.path)).replace(/\\/g, '/').replace(/\.ts$/, ''); return STUBS[rel] !== undefined ? { path: rel, namespace: 'stub' } : undefined; });
  b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'js' }));
} };

// ---------- the fake network ----------
const MANIFESTS = {
  'https://subs.example.test/cfg/manifest.json': { id: 'sub.only', name: 'Subs Only', version: '1.0.0', resources: ['subtitles'], types: ['movie', 'series'], idPrefixes: ['tt'] },
  'https://both.example.test/manifest.json': { id: 'both', name: 'Both', version: '2.0.0', resources: ['stream', { name: 'subtitles', types: ['series'], idPrefixes: ['kitsu', 'tt'] }], types: ['series'], idPrefixes: ['tt', 'kitsu'] },
  'https://broken.example.test/manifest.json': { id: 'broken', name: 'Broken', version: '1.0.0', resources: [{ name: 'subtitles' }], idPrefixes: ['tt'] },
  'https://badjson.example.test/manifest.json': { id: 'badjson', name: 'Bad JSON', version: '1.0.0', resources: ['subtitles'] },
  'https://catalog.example.test/manifest.json': { id: 'catalog', name: 'Catalog', version: '1.0.0', resources: ['catalog', 'meta'] },
  'https://none.example.test/manifest.json': { id: 'none', name: 'None', version: '1.0.0', resources: ['addon_catalog'] },
};
const asked = []; const ever = [];
let gate = '';
globalThis.__net = async (u, init) => {
  asked.push({ u, headers: Object.keys(init.headers || {}) }); ever.push(u);
  if (MANIFESTS[u]) return { status: 200, url: u, headers: {}, body: JSON.stringify(MANIFESTS[u]) };
  if (u.startsWith('https://subs.example.test/cfg/subtitles/')) return { status: 200, url: u, headers: {}, body: JSON.stringify({ subtitles: [
    { id: '101', url: 'https://subs.example.test/dl/101', lang: 'eng' }, { id: '102', url: 'https://subs.example.test/dl/One%20Piece%2005.ar.srt', lang: 'ara' },
    { id: '103', url: 'https://cdn.example.test/x.vtt', lang: 'Japanese' }, { id: '104', url: 'https://subs.example.test/dl/104', lang: 'pt-BR' },
    { id: '105', url: 'javascript:alert(1)', lang: 'en' }, { id: '106', lang: 'en' }, null, 'junk'] }) };
  if (u.startsWith('https://both.example.test/subtitles/')) return { status: 200, url: u, headers: {}, body: JSON.stringify({ subtitles: [{ id: 'k1', url: 'https://both.example.test/k1.srt', lang: 'en' }] }) };
  if (gate && u.startsWith(gate)) return { status: 403, url: u, headers: { 'content-type': 'text/html' }, body: '<!DOCTYPE html><html><head><title>Checking your browser</title><script>window._cf_chl_opt={cType:1};</script></head><body></body></html>' };
  if (u.startsWith('https://broken.example.test/')) return { status: 500, url: u, headers: {}, body: 'oops' };
  if (u.startsWith('https://badjson.example.test/')) return { status: 200, url: u, headers: {}, body: '<html>not json</html>' };
  if (/\/stream\//.test(u)) return { status: 200, url: u, headers: {}, body: JSON.stringify({ streams: [] }) };
  return { status: 404, url: u, headers: {}, body: '' };
};
globalThis.__store = { 'anime:providers': [{ id: 'stremio:old', name: 'Old record', version: '1', format: 'stremio', code: 'https://old.example.test', repo: 'https://old.example.test/manifest.json', media: 'tt', enabled: true }] };
globalThis.__settings = { animeRepos: [], subLangs: ['en', 'ar'], addonSettings: {} };
globalThis.window = globalThis; globalThis.addEventListener = () => {};
// (The stream gathering reads its strings from the real i18n, which looks up the saved language.)
const ls = new Map(); globalThis.localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };

(async () => {
  const entry = `export * as P from './anime/providers'; export * as S from './subs/search'; export * as M from './subs/manifestSubs'; export * as K from './anime/market';`;
  const out = await esb.build({ stdin: { contents: entry, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', write: false, plugins: [stubPlugin], logLevel: 'error' });
  const { P, S, M, K } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));

  // ---------- installing ----------
  for (const u of ['https://subs.example.test/cfg/manifest.json', 'https://both.example.test/manifest.json', 'https://broken.example.test/manifest.json', 'https://badjson.example.test/manifest.json']) await P.installRepo(u);
  const list = await P.providers(); const by = (id) => list.find((p) => p.id === id);
  ok('a subtitles-only manifest is taken, its resources kept', JSON.stringify(by('stremio:sub.only')?.serves) === '["subtitles"]' && by('stremio:sub.only').code === 'https://subs.example.test/cfg', by('stremio:sub.only'));
  ok('a manifest with streams and subtitles keeps both, and its subtitles\' own types and prefixes', JSON.stringify(by('stremio:both')?.serves) === '["stream","subtitles"]' && JSON.stringify(by('stremio:both').subtitles) === '{"types":["series"],"idPrefixes":["kitsu","tt"]}', by('stremio:both'));
  let err = null; try { await P.installRepo('https://none.example.test/manifest.json'); } catch (e) { err = e; }
  ok('a manifest serving none of streams, subtitles, catalogues, title data is refused', !!err && !(await P.providers()).some((p) => p.id === 'stremio:none'), err?.message);
  await P.installRepo('https://catalog.example.test/manifest.json');
  ok('a catalogue / title-data add-on is taken, its resources kept', JSON.stringify((await P.providers()).find((p) => p.id === 'stremio:catalog')?.serves) === '["catalog","meta"]');
  ok('streams: the old record and a streaming add-on yes, a subtitles-only one no', P.servesStreams(by('stremio:old')) && P.servesStreams(by('stremio:both')) && !P.servesStreams(by('stremio:sub.only')));

  // ---------- the sources listed ----------
  const srcs = await S.subtitleSources(); const ids = srcs.map((a) => a.id);
  ok('the sources: the installed one, then each enabled manifest add-on serving subtitles (not the old stream record)', JSON.stringify(ids) === JSON.stringify(['subs-standin', 'manifest:stremio:sub.only', 'manifest:stremio:both', 'manifest:stremio:broken', 'manifest:stremio:badjson']), ids);
  ok('a manifest source is named after its add-on', srcs[1].name === 'Subs Only' && srcs[1].kind === 'subtitle-source');

  // ---------- an episode searched ----------
  const card = { kind: 'series', title: 'One Piece', titles: ['One Piece'], ids: { imdb: 'tt0388629', kitsu: 12 } };
  const q = S.queryFor(card, 1, 5, ['en', 'ar']); q.fileName = 'One Piece - 05.mkv'; q.videoSize = 123456;
  asked.length = 0; const seen = {};
  const all = await S.searchSubtitles(q, (a, res) => { seen[a.id] = res instanceof Error ? `error: ${res.message}` : res.length; });
  const subUrl = 'https://subs.example.test/cfg/subtitles/series/tt0388629:1:5/filename=One%20Piece%20-%2005.mkv&videoSize=123456.json';
  ok('the subtitles request: type, IMDb id with season and episode, the file name and size', asked.some((x) => x.u === subUrl), asked.map((x) => x.u));
  ok('a Kitsu-taking add-on asked by Kitsu id and episode', asked.some((x) => x.u === 'https://both.example.test/subtitles/series/kitsu:12:5/filename=One%20Piece%20-%2005.mkv&videoSize=123456.json'), asked.map((x) => x.u));
  ok('nothing sent but Accept (no key, no cookie)', asked.filter((x) => /example\.test\/(cfg\/)?subtitles\//.test(x.u)).every((x) => JSON.stringify(x.headers) === '["Accept"]'), asked);
  ok('requests only to the add-ons\' own addresses (and the installed source\'s fake)', asked.every((x) => /^https:\/\/(subs|both|broken|badjson)\.example\.test\//.test(x.u)), asked.map((x) => x.u));
  ok('each source answered: the broken add-on an error, bad JSON no results, the others their results', seen['subs-standin'] === 1 && seen['manifest:stremio:sub.only'] === 4 && seen['manifest:stremio:both'] === 1 && /^error: HTTP 500/.test(seen['manifest:stremio:broken']) && seen['manifest:stremio:badjson'] === 0, seen);
  const mine = all.filter((r) => r.addon === 'manifest:stremio:sub.only');
  ok('results beside the installed source\'s', all.some((r) => r.addon === 'subs-standin') && mine.length === 4, all.map((r) => r.addon));
  ok('languages as the app\'s codes (eng, ara, Japanese, pt-BR)', JSON.stringify(mine.map((r) => r.language)) === '["en","ar","ja","pt"]', mine.map((r) => r.language));
  ok('direct links kept; a bad link or none left out', JSON.stringify(mine.map((r) => r.url)) === JSON.stringify(['https://subs.example.test/dl/101', 'https://subs.example.test/dl/One%20Piece%2005.ar.srt', 'https://cdn.example.test/x.vtt', 'https://subs.example.test/dl/104']), mine.map((r) => r.url));
  ok('the site is the add-on\'s name; a file name as the title when the link has one', mine.every((r) => r.site === 'Subs Only') && mine[1].title === 'One Piece 05.ar.srt' && mine[0].title === 'One Piece - 05 · 101', mine.map((r) => r.title));
  ok('the link needs no second step', (await S.resolveLink(mine[0], q)).url === 'https://subs.example.test/dl/101');
  ok('ranked with the others by language', (await S.rankForEpisode(all, { langs: ['ar', 'en'], episode: 5 }))[0].r.language === 'ar');

  gate = 'https://broken.example.test/subtitles/'; let told = null; await S.searchSubtitles(q, (a, res) => { if (a.id === 'manifest:stremio:broken') told = res; }); gate = '';
  ok('a site that shows a check: said so, with the address to open once', told?.code === 'check' && told.site === 'https://broken.example.test', told);

  // ---------- a movie, the per-source switch, an add-on turned off ----------
  const mq = S.queryFor({ kind: 'movie', title: 'A Film', titles: ['A Film'], ids: { imdb: 'tt0111161' } }, undefined, undefined, ['en']);
  ok('a movie: no extra segment when nothing is known of the file', M.subtitlesUrl(by('stremio:sub.only'), mq) === 'https://subs.example.test/cfg/subtitles/movie/tt0111161.json', M.subtitlesUrl(by('stremio:sub.only'), mq));
  ok('an add-on whose subtitles are series-only is not asked for a movie', M.subtitlesUrl(by('stremio:both'), mq) === null);
  asked.length = 0; await S.searchSubtitles(q, () => {}, (a) => a.id !== 'manifest:stremio:sub.only');
  ok('a source switched off (the auto search\'s per-source switch) is not asked', !asked.some((x) => x.u.startsWith('https://subs.example.test/')) && asked.some((x) => x.u.startsWith('https://both.example.test/')), asked.map((x) => x.u));
  await P.setEnabled('stremio:badjson', false);
  ok('an add-on disabled in Settings is not a source', !(await S.subtitleSources()).some((a) => a.id === 'manifest:stremio:badjson'));

  // ---------- streams ----------
  asked.length = 0;
  const aq = { media: { format: 'TV', episodes: 1100 }, anilistId: 21, kitsuId: 12, imdbId: 'tt0388629', titles: ['One Piece'], episode: 5, resolution: '', exclusions: [] };
  const chips = []; await P.searchAll(aq, (p) => chips.push(p.id));
  ok('a torrent/stream search asks the streaming add-ons only', chips.includes('stremio:both') && chips.includes('stremio:old') && !chips.includes('stremio:sub.only') && !chips.includes('stremio:broken'), chips);
  ok('no stream request to a subtitles-only add-on', !asked.some((x) => /\/stream\//.test(x.u) && /^https:\/\/(subs|broken|badjson)\./.test(x.u)) && asked.some((x) => x.u.startsWith('https://both.example.test/stream/')), asked.map((x) => x.u));
  ok('runProvider on a subtitles-only add-on answers nothing, asks nothing', (await P.runProvider(by('stremio:sub.only'), aq)).length === 0 && !asked.some((x) => x.u.startsWith('https://subs.example.test/cfg/stream')));
  ok('the old stream record is never asked for subtitles', ever.length > 0 && !ever.some((u) => u.startsWith('https://old.example.test/subtitles')));

  // ---------- a community list of manifest add-ons, read as a marketplace ----------
  const L = (o) => K.listedEntry(o);
  const good = L({ transportUrl: 'https://one.example.test/x/manifest.json', manifest: { id: 'one', name: 'One', version: '1', resources: ['catalog', { name: 'stream', types: ['series'] }], idPrefixes: ['tt', 'kitsu'] } });
  ok('a listed add-on that hands out streams becomes an entry', !!good && good.entry.id === 'stremio:one' && good.entry.code === 'https://one.example.test/x' && good.entry.serves.join() === 'stream,catalog' && good.entry.media === 'tt,kitsu' && !good.needsSetup, good);
  ok('a catalogue-only add-on is listed too', L({ transportUrl: 'https://two.example.test/manifest.json', manifest: { id: 'two', name: 'Two', version: '1', resources: ['catalog'] } })?.entry.serves.join() === 'catalog');
  const three = L({ transportUrl: 'https://three.example.test/manifest.json', manifest: { id: 'three', name: 'Three', version: '1', resources: ['stream'], behaviorHints: { configurationRequired: true } } });
  ok('one that must be configured first is listed as needing setting up', !!three && three.needsSetup === true && three.entry.hints.configurationRequired === true, three);
  ok('one meant for adults, or serving nothing the app uses, is left out', L({ transportUrl: 'https://six.example.test/manifest.json', manifest: { id: 'six', name: 'Six', version: '1', resources: ['stream'], behaviorHints: { adult: true } } }) === null && L({ transportUrl: 'https://seven.example.test/manifest.json', manifest: { id: 'seven', name: 'Seven', version: '1', resources: ['addon_catalog'] } }) === null);
  ok('a manifest without a version is left out', L({ transportUrl: 'https://eight.example.test/manifest.json', manifest: { id: 'eight', name: 'Eight', resources: ['stream'] } }) === null);
  ok('a plain-http or malformed address is left out', L({ transportUrl: 'http://four.example.test/manifest.json', manifest: { id: 'four', name: 'Four', resources: ['stream'] } }) === null && L({ manifest: { id: 'five', name: 'Five', resources: ['stream'] } }) === null && L(null) === null);
  console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
