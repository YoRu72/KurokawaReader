// Catalogues and title data from manifest add-ons (src/tv/addonCatalog.ts), with fakes only — no site is ever asked:
// the app's modules compiled for this test with the database, the network, the settings, the page's building blocks
// and the strings replaced. Checked: the addresses (extras in order and encoded, `skip` only past 0, the manifest's
// query string carried, the add-on's own origin only); answers of the wrong shape read as nothing; the same address
// asked twice at once is one request; kept answers and their expiry; paging stops on an empty page or three pages
// with nothing new; at most three catalogue requests at once; an add-on asked only for what it serves; the rows and
// the search; title data mapped (episodes from `videos`); the health record; and a link that adds an add-on (the
// add-on link scheme, the app's own) shown in a sheet that asks first — nothing installed until «Install».
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };

const STUBS = {
  db: `const store = globalThis.__store; export const db = { getMeta: async (k) => store[k], setMeta: async (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); }, putFile: async () => {}, deleteFile: async () => {} };`,
  http: `export const request = (u, i) => globalThis.__net(u, i || {}); export const addonFetch = () => async () => ({ ok: false, status: 500, text: async () => '' });`,
  'storage/recovery': `export const setItemWithRecovery = (k, v) => globalThis.localStorage?.setItem(k, v);`,
  settings: `const s = globalThis.__settings; export const getSettings = () => s; export const updateSettings = (p) => Object.assign(s, p); export const onSettingsChange = () => () => {};`,
  addons: `export const loadIndex = async () => ({ addons: [] }); export const installed = () => false; export const addonSettings = () => ({}); export const moduleUrl = async () => null;`,
  anilist: `export const idsOf = () => ({}); export const titlesOf = () => []; export const episodeArt = async () => new Map();`,
  'anime/cryptojs': `export const CryptoJS = {};`, 'anime/tsjs': `export const toJs = async (s) => s;`,
  i18n: `export const t = (k, v) => k + (v ? ' ' + JSON.stringify(v) : ''); export const localDigits = (n) => String(n); export const getLang = () => 'en'; export const formatBytes = (n) => String(n); export const countFiles = (n) => String(n);`,
  'views/faultToast': `export const toastFault = (e, lead) => globalThis.__toasts.push({ m: lead + ': ' + e.message, kind: 'error' });`,
  'ui/dom': `const mk = (tag, a, ...kids) => ({ tag, a: a || {}, kids: kids.flat().filter((k) => k !== null && k !== undefined && k !== false), disabled: false, get text() { return this.kids.map((k) => typeof k === 'string' ? k : k.text || '').join(''); } });
    export const h = mk; export const icon = (n) => mk('i', { name: n }); export const iconButton = (n, label) => mk('button', { name: n, 'aria-label': label });
    export const toast = (m, kind) => globalThis.__toasts.push({ m, kind });
    export const openSheet = (title) => { const sh = { title, closed: false, el: { classList: { add() {} } }, body: mk('body'), actions: mk('actions'), close() { sh.closed = true; } }; sh.body.append = (...k) => sh.body.kids.push(...k); sh.actions.append = (...k) => sh.actions.kids.push(...k); globalThis.__sheets.push(sh); return sh; };`,
};
const stubPlugin = { name: 'stubs', setup(b) {
  b.onResolve({ filter: /^\.\.?\// }, (a) => { const rel = path.relative(SRC, path.resolve(a.resolveDir, a.path)).replace(/\\/g, '/').replace(/\.ts$/, '').replace(/\/index$/, ''); return STUBS[rel] !== undefined ? { path: rel, namespace: 'stub' } : undefined; });
  b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'js' }));
} };

// ---------- the fake network ----------
const CAT = { id: 'cat', name: 'Cat Add-on', version: '1.0.0', resources: ['catalog', { name: 'meta', types: ['series', 'anime'], idPrefixes: ['cat:'] }], types: ['series', 'movie'], idPrefixes: ['cat:'],
  catalogs: [{ type: 'series', id: 'top', name: 'Top', extra: [{ name: 'genre', options: ['Drama'] }, { name: 'skip' }, { name: 'search' }] }, { type: 'movie', id: 'needs', name: 'Needs', extra: [{ name: 'genre', isRequired: true }] }, { type: 'series', id: 'old', extraRequired: ['search'] }],
  behaviorHints: { configurable: true, p2p: false } };
const MANIFESTS = {
  'https://cat.example.test/u/manifest.json?key=abc': CAT,
  'https://meta.example.test/manifest.json': { id: 'meta.only', name: 'Meta Only', version: '1', resources: ['meta'], types: ['series'], idPrefixes: ['tt'] },
  'https://stream.example.test/manifest.json': { id: 'stream.only', name: 'Stream Only', version: '1', resources: ['stream'], catalogs: [{ type: 'series', id: 'x' }] },
};
const item = (i, extra = {}) => ({ id: `cat:${i}`, type: 'series', name: `Title ${i}`, poster: `https://cat.example.test/p/${i}.jpg`, genres: i % 2 ? ['Drama'] : ['Comedy'], ...extra });
const asked = []; let hold = null; let inflightNow = 0; let inflightMax = 0;
globalThis.__net = async (u, init) => {
  asked.push({ u, headers: Object.keys(init.headers || {}) });
  if (MANIFESTS[u]) return { status: 200, url: u, headers: {}, body: JSON.stringify(MANIFESTS[u]) };
  inflightNow++; inflightMax = Math.max(inflightMax, inflightNow);
  try {
    if (hold) await hold;
    const m = /^https:\/\/cat\.example\.test\/u\/catalog\/series\/top(?:\/([^.]*))?\.json\?key=abc$/.exec(u);
    if (m) {
      const ex = new URLSearchParams(m[1] || ''); const skip = Number(ex.get('skip') || 0);
      if (ex.get('search')) return { status: 200, url: u, headers: {}, body: JSON.stringify({ metas: [item(1), item(50, { id: 'tt0000050', name: 'Shared' })] }) };
      if (skip >= 26 || (skip >= 20 && ex.get('genre'))) return { status: 200, url: u, headers: {}, body: JSON.stringify({ metas: [] }) };
      if (skip >= 20) return { status: 200, url: u, headers: {}, body: JSON.stringify({ metas: [item(19), item(18)] }) }; // repeats only
      return { status: 200, url: u, headers: {}, body: JSON.stringify({ metas: Array.from({ length: 10 }, (_, i) => item(skip + i)) }) };
    }
    if (u.startsWith('https://cat.example.test/u/catalog/movie/junk')) return { status: 200, url: u, headers: {}, body: JSON.stringify({ metas: [item(1), null, 'junk', { id: 'x', type: 'series' }, { name: 'no id', type: 'series' }, { id: 'nt', name: 'No type' }, item(1), item(2)] }) };
    if (u.startsWith('https://cat.example.test/u/catalog/movie/bad')) return { status: 200, url: u, headers: {}, body: '<html>' };
    if (u.startsWith('https://cat.example.test/u/catalog/movie/err')) return { status: 503, url: u, headers: {}, body: '' };
    if (u.startsWith('https://cat.example.test/u/catalog/movie/slow')) return { status: 200, url: u, headers: {}, body: JSON.stringify({ metas: [item(1)] }) };
    if (u === 'https://cat.example.test/u/meta/anime/cat%3A7.json?key=abc') return { status: 200, url: u, headers: {}, body: JSON.stringify({ meta: { id: 'cat:7', type: 'anime', name: 'Seven', genres: ['Drama'], imdbRating: 7.5, trailerStreams: [{ ytId: 'yt7' }],
      videos: [{ id: 'cat:7:1:2', title: 'Two', season: 1, episode: 2 }, { id: 'cat:7:1:1', title: 'One', season: 1, episode: 1, released: '2020-01-01T00:00:00Z', thumbnail: 'https://cat.example.test/t.jpg', overview: 'Start' }, { id: 'sp', title: 'Special', season: 0, number: 1 }, { id: 'nonum', title: 'No number' }, { id: 'notitle', season: 1, episode: 3 }, 'junk'] } }) };
    if (u.startsWith('https://cat.example.test/u/meta/')) return { status: 200, url: u, headers: {}, body: JSON.stringify({ nothing: true }) };
    if (u.startsWith('https://meta.example.test/meta/series/tt1.json')) return { status: 200, url: u, headers: {}, body: JSON.stringify({ meta: { id: 'tt1', type: 'series', name: 'From meta' } }) };
    return { status: 404, url: u, headers: {}, body: '' };
  } finally { inflightNow--; }
};
globalThis.__store = { 'anime:providers': [] }; globalThis.__settings = { animeRepos: [], addonSettings: {} };
globalThis.__toasts = []; globalThis.__sheets = [];
const ls = new Map(); globalThis.localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };
globalThis.window = globalThis; globalThis.addEventListener = () => {};

(async () => {
  const entry = `export * as P from './anime/providers'; export * as A from './tv/addonCatalog'; export * as H from './anime/addonHealth'; export * as L from './views/addonLink';`;
  const out = await esb.build({ stdin: { contents: entry, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', write: false, plugins: [stubPlugin], logLevel: 'error' });
  const { P, A, H, L } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));

  // ---------- installing: what each serves kept on the record ----------
  for (const u of Object.keys(MANIFESTS)) await P.installRepo(u);
  const all = await P.providers(); const cat = all.find((p) => p.id === 'stremio:cat'); const metaOnly = all.find((p) => p.id === 'stremio:meta.only'); const streamOnly = all.find((p) => p.id === 'stremio:stream.only');
  ok('a catalogue add-on: serves, catalogues, hints, the query string kept aside', JSON.stringify(cat.serves) === '["catalog","meta"]' && cat.catalogs.length === 3 && cat.hints.configurable === true && cat.query === '?key=abc' && cat.code === 'https://cat.example.test/u', cat);
  ok('its title data\'s own types and prefixes', JSON.stringify(cat.metaRes) === '{"types":["series","anime"],"idPrefixes":["cat:"]}', cat.metaRes);
  ok('catalogues listed by an add-on that does not serve them are not kept', !streamOnly.catalogs);

  // ---------- addresses ----------
  ok('ids and values escaped strictly (only letters, digits and -_.~ left)', A.enc("a*b'c~d.e_f-g h:i") === 'a%2Ab%27c~d.e_f-g%20h%3Ai', A.enc("a*b'c~d.e_f-g h:i"));
  ok('extras in order, encoded, joined with &', A.extraPart({ skip: 20, genre: 'Sci-Fi & more', search: 'a b/c' }) === 'search=a%20b%2Fc&genre=Sci-Fi%20%26%20more&skip=20', A.extraPart({ skip: 20, genre: 'Sci-Fi & more', search: 'a b/c' }));
  ok('skip only past 0', A.extraPart({ skip: 0 }) === '' && A.extraPart({ genre: 'Drama', skip: 0 }) === 'genre=Drama');
  ok('a catalogue address with the manifest\'s query string carried', A.resourceUrl(cat, 'catalog', 'series', 'top', { genre: 'Drama', skip: 10 }) === 'https://cat.example.test/u/catalog/series/top/genre=Drama&skip=10.json?key=abc');
  ok('a title\'s address (the type as named, the id escaped)', A.resourceUrl(cat, 'meta', 'anime', 'cat:7') === 'https://cat.example.test/u/meta/anime/cat%3A7.json?key=abc' && A.resourceUrl(cat, 'meta', 'series', '../../x') === 'https://cat.example.test/u/meta/series/..%2F..%2Fx.json?key=abc', A.resourceUrl(cat, 'meta', 'anime', 'cat:7'));
  ok('no address off an http(s) origin', A.resourceUrl({ ...cat, code: 'javascript:alert(1)' }, 'meta', 'series', 'x') === null && A.resourceUrl({ ...cat, code: 'not a url' }, 'meta', 'series', 'x') === null);

  // ---------- reading answers ----------
  const page = await A.catalogPage(cat, cat.catalogs[0]);
  ok('a catalogue page: its items', page.length === 10 && page[0].id === 'cat:0' && page[0].addon === 'stremio:cat' && page[0].type === 'series', page.map((m) => m.id));
  const junk = await A.catalogPage(cat, { type: 'movie', id: 'junk' });
  ok('items without an id, a type or a name left out; a repeat kept once', junk.map((m) => m.id).join() === 'cat:1,cat:2', junk.map((m) => m.id));
  ok('nothing sent but Accept', asked.filter((x) => x.u.includes('/catalog/')).every((x) => JSON.stringify(x.headers) === '["Accept"]'));
  const bad = await A.catalogPage(cat, { type: 'movie', id: 'bad' });
  ok('an answer that is not JSON is an empty page, not an error', Array.isArray(bad) && bad.length === 0);
  ok('the wrong shapes read as nothing', A.mapMeta(null, 'a') === null && A.mapMeta({ id: 'x', name: 'X' }, 'a') === null && A.mapMeta({ id: 'x', type: 'movie', name: 'X', genres: 'Drama', videos: 'no' }, 'a').genres.join() === 'Drama');
  ok('a title found in meta, data.meta, data or the answer itself', ['meta', 'dm', 'data', 'root'].every((k) => { const t = { id: 'i', type: 'movie', name: 'N' }; const j = k === 'meta' ? { meta: t } : k === 'dm' ? { data: { meta: t } } : k === 'data' ? { data: t } : t; return A.unwrapMeta(j)?.name === 'N'; }) && A.unwrapMeta({ meta: { id: 'i' } }) === null);
  let threw = null; try { await A.catalogPage(cat, { type: 'movie', id: 'err' }); } catch (e) { threw = e; }
  ok('an HTTP failure is told (the row says it)', !!threw && /503/.test(threw.message));
  ok('the health record: the failure\'s short reason kept, stored', /503/.test(H.healthOf('stremio:cat').err) && JSON.parse(ls.get('kt.addonHealth'))['stremio:cat'].err === 'HTTP 503');
  await A.catalogPage(cat, cat.catalogs[0], { genre: 'Drama' });
  ok('a good answer after it: the time of the last success', H.healthOf('stremio:cat').ok > 0 && !H.healthOf('stremio:cat').err);

  // ---------- one request per address at a time; kept answers ----------
  A.forgetAll(); asked.length = 0;
  let release; hold = new Promise((r) => { release = r; });
  const two = Promise.all([A.catalogPage(cat, cat.catalogs[0], { skip: 10 }), A.catalogPage(cat, cat.catalogs[0], { skip: 10 })]);
  await new Promise((r) => setTimeout(r, 10)); release(); hold = null; const [x1, x2] = await two;
  ok('the same address asked twice at once is one request', asked.filter((x) => x.u.includes('skip=10')).length === 1 && x1.length === 10 && x2.length === 10, asked.map((x) => x.u));
  await A.catalogPage(cat, cat.catalogs[0], { skip: 10 });
  ok('asked again soon: the kept answer', asked.filter((x) => x.u.includes('skip=10')).length === 1);
  const realNow = Date.now; Date.now = () => realNow() + 16 * 60000;
  await A.catalogPage(cat, cat.catalogs[0], { skip: 10 });
  ok('after 15 minutes a catalogue page is asked again', asked.filter((x) => x.u.includes('skip=10')).length === 2);
  Date.now = realNow;
  await A.addonMeta('anime', 'cat:7'); const before = asked.length;
  Date.now = () => realNow() + 5 * 3600000; await A.addonMeta('anime', 'cat:7');
  ok('title data kept for hours', asked.length === before);
  Date.now = () => realNow() + 7 * 3600000; await A.addonMeta('anime', 'cat:7');
  ok('and asked again after 6 hours', asked.length === before + 1); Date.now = realNow;

  // ---------- three catalogue requests at once ----------
  A.forgetAll(); inflightMax = 0; hold = new Promise((r) => { release = r; });
  const many = Promise.all(Array.from({ length: 7 }, (_, i) => A.catalogPage(cat, { type: 'movie', id: `slow${i}` })));
  await new Promise((r) => setTimeout(r, 20)); const during = inflightMax; release(); hold = null; await many;
  ok('at most three catalogue requests at once', during === 3 && inflightMax === 3, { during, inflightMax });

  // ---------- paging ----------
  A.forgetAll(); asked.length = 0;
  const pg = A.pager(cat, cat.catalogs[0]);
  const p1 = await pg.next(); const p2 = await pg.next(); const p3 = await pg.next();
  ok('pages by skip: 10 new, then 10 new', p1.length === 10 && p2.length === 10 && p2[0].id === 'cat:10', { p1: p1.length, p2: p2.map((m) => m.id) });
  ok('pages with nothing new three times: done, nothing more', p3.length === 0 && pg.done && asked.filter((x) => /skip=2\d/.test(x.u)).length === 3, asked.map((x) => x.u));
  const p4 = await pg.next(); ok('a finished pager asks nothing', p4.length === 0 && asked.filter((x) => /skip=/.test(x.u)).length === 4);
  A.forgetAll(); asked.length = 0;
  const pq = A.pager(cat, cat.catalogs[0], { genre: 'Drama' }); await pq.next(); await pq.next(); const last = await pq.next();
  ok('an empty page ends paging at once', last.length === 0 && pq.done && asked.filter((x) => /genre=Drama&skip=20/.test(x.u)).length === 1 && !asked.some((x) => /skip=2[1-9]/.test(x.u)), asked.map((x) => x.u));
  const once = A.pager(cat, { type: 'series', id: 'top', extra: [{ name: 'genre' }] }); await once.next();
  ok('a catalogue that does not take skip is one page', once.done);

  // ---------- only what it serves ----------
  asked.length = 0;
  ok('a stream-only add-on is never asked for a catalogue', (await A.catalogPage(streamOnly, { type: 'series', id: 'x' })).length === 0 && !asked.some((x) => x.u.startsWith('https://stream.example.test/catalog')));
  ok('rows: each catalogue with no extra marked required (short-form lists not read), keyed by the manifest id', JSON.stringify(A.rowsOf(await P.providers()).map((r) => r.key)) === '["cat:series:top","cat:series:old"]', A.rowsOf(await P.providers()).map((r) => r.key));
  ok('a hidden row left out', JSON.stringify(A.rowsOf(await P.providers(), ['cat:series:top']).map((r) => r.key)) === '["cat:series:old"]');
  ok('a row key seen twice: the first', A.rowsOf([cat, { ...cat, id: 'stremio:cat', name: 'Again' }]).length === 2);
  ok('a disabled add-on has no rows', A.rowsOf((await P.providers()).map((p) => ({ ...p, enabled: false }))).length === 0);
  ok('an adult add-on\'s rows only when adult titles are allowed', A.rowsOf([{ ...cat, hints: { adult: true } }]).length === 0 && A.rowsOf([{ ...cat, hints: { adult: true } }], [], true).length === 2);
  asked.length = 0;
  const found = await A.searchAddons('title');
  ok('search asks the catalogues with a `search` extra and no other required, merged without repeats', found.map((m) => m.id).join() === 'cat:1,tt0000050' && asked.filter((x) => x.u.includes('search=title')).length === 1 && !asked.some((x) => x.u.includes('/catalog/movie/needs')), { f: found.map((m) => m.id), a: asked.map((x) => x.u) });
  ok('meta: only add-ons that take the type and prefix', A.takesId(cat, 'anime', 'cat:7') && !A.takesId(cat, 'anime', 'tt1') && !A.takesId(cat, 'channel', 'cat:7') && !A.takesId(streamOnly, 'series', 'tt1') && A.takesId(metaOnly, 'series', 'tt1') && !A.takesId({ ...metaOnly, metaRes: { types: [], idPrefixes: [] } }, 'series', 'tt1'));

  // ---------- title data ----------
  const m7 = await A.addonMeta('anime', 'cat:7');
  ok('title data mapped: type, rating, trailer', m7.id === 'cat:7' && m7.type === 'series' && m7.addonType === 'anime' && m7.imdbRating === '7.5' && m7.trailer === 'yt7', m7);
  ok('episodes from videos: numbered ones with a title, in order, the specials last', m7.videos.map((v) => `${v.season}:${v.episode}:${v.name}`).join() === '1:1:One,1:2:Two,0:1:Special' && m7.videos[0].thumbnail === 'https://cat.example.test/t.jpg' && m7.videos[0].overview === 'Start', m7.videos);
  ok('no add-on giving the title: null, not an error', (await A.addonMeta('anime', 'cat:404')) === null && (await A.addonMeta('series', 'zz:1')) === null);
  ok('an IMDb id the built-in lookup lacks: from an add-on that gives it', (await A.addonMeta('series', 'tt1'))?.name === 'From meta');
  await A.catalogPage(cat, cat.catalogs[0]);
  ok('«More like this»: same genre from the catalogue it came from', A.similarTo({ id: 'cat:1', genres: ['Drama'] }).every((x) => x.genres.includes('Drama') && x.id !== 'cat:1') && A.similarTo({ id: 'cat:1', genres: ['Drama'] }).length > 0 && A.similarTo({ id: 'nowhere', genres: ['Drama'] }).length === 0);

  // ---------- links that add an add-on ----------
  ok('the add-on link scheme read as https', A.addonLink('stremio://cat.example.test/u/manifest.json?key=abc')?.url === 'https://cat.example.test/u/manifest.json?key=abc');
  ok('the app\'s own link: its https address', A.addonLink('kurokawatools://addon?url=' + encodeURIComponent('https://meta.example.test/manifest.json'))?.host === 'meta.example.test');
  ok('anything else refused (http, a scheme link without a host, a password in it, junk)', [A.addonLink('kurokawatools://addon?url=http%3A%2F%2Fx.test%2Fmanifest.json'), A.addonLink('stremio:///x/manifest.json'), A.addonLink('stremio://nohost/manifest.json'), A.addonLink('stremio://'), A.addonLink('https://u:p@x.test/manifest.json'), A.addonLink('kurokawatools://addon'), A.addonLink('nonsense')].every((x) => x === null));
  ok('a scheme link to a host with digits, or localhost, accepted and made whole', A.addonLink('stremio://10x/a/')?.url === 'https://10x/a/manifest.json' && A.addonLink('stremio://localhost/m/manifest.json#f')?.url === 'https://localhost/m/manifest.json');
  const N = A.normalizeManifestUrl;
  ok('a typed address made whole (scheme, fragment, trailing slashes, /manifest.json, query kept)', N(' example.test/a// ') === 'https://example.test/a/manifest.json' && N('stremio://h.test/x/manifest.json?k=1#top') === 'https://h.test/x/manifest.json?k=1' && N('http://h.test/x/?k=1') === 'http://h.test/x/manifest.json?k=1' && N('https://h.test/x?') === 'https://h.test/x/manifest.json' && N('  ') === null, [N(' example.test/a// '), N('stremio://h.test/x/manifest.json?k=1#top'), N('http://h.test/x/?k=1'), N('https://h.test/x?')]);
  const nBefore = (await P.providers()).length; asked.length = 0;
  L.addonLinkSheet('kurokawatools://addon?url=' + encodeURIComponent('https://new.example.test/manifest.json'));
  const sh = globalThis.__sheets.pop();
  ok('a link opens a sheet that shows its host, and installs nothing by itself', !!sh && JSON.stringify(sh.body.kids).includes('new.example.test') && asked.length === 0 && (await P.providers()).length === nBefore);
  MANIFESTS['https://new.example.test/manifest.json'] = { id: 'new', name: 'New One', version: '1', resources: ['catalog'], catalogs: [{ type: 'movie', id: 'n' }] };
  await sh.actions.kids[0].a.onclick(); await new Promise((r) => setTimeout(r, 5));
  ok('«Install» in the sheet installs it', (await P.providers()).some((p) => p.id === 'stremio:new') && sh.closed);
  globalThis.__toasts.length = 0; L.addonLinkSheet('kurokawatools://addon?url=javascript%3Aalert(1)');
  ok('a bad link: said so, no sheet', globalThis.__toasts.some((x) => x.kind === 'error') && globalThis.__sheets.length === 0);

  console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
