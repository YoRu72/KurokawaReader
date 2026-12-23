// The app's own AniList layer (src/anilist.ts and what it uses) in plain node, on a made-up clock, against a made-up
// AniList: a minute passes in a moment, nothing leaves the machine. The database, the settings, the words and the user's
// covers are stand-ins; the queue, the batcher, the kept copies and every query are the app's.
//   const w = await world({ count: 'rolling' | 'fixed' | 'clumps' });  w.al.media(1); await w.run(2000);
// The made-up AniList allows 30 a minute and counts them in one of three ways — how the real one does is not known
// (measured: neither quite a rolling minute nor a fixed one) — says what is left with every answer, refuses with a 429
// past it, and asks one minute then.
const path = require('node:path'); const esbuild = require('esbuild');
const SRC = path.join(__dirname, '..', '..', 'src');
const STUBS = {
  db: `export const openMeta = async () => ({ transaction: () => ({ objectStore: () => ({ getAllKeys: () => { const q = {}; q.result = [...globalThis.__w.db.keys()].filter((k) => k.startsWith('ainfo:')); queueMicrotask(() => q.onsuccess()); return q; } }) }) });
    export const db = { getMeta: async (k) => { const s = globalThis.__w.slowDb; if (s) await new Promise((r) => setTimeout(r, s)); const x = globalThis.__w.db.get(k); return x === undefined ? undefined : JSON.parse(x); }, setMeta: async (k, v) => { globalThis.__w.db.set(k, JSON.stringify(v)); }, deleteMeta: async (k) => { globalThis.__w.db.delete(k); } }; export const uid = () => 'x';`,
  settings: `export const getSettings = () => globalThis.__w.settings; export const updateSettings = (p) => Object.assign(globalThis.__w.settings, p); export const onSettingsChange = () => () => {};`,
  i18n: `export const t = (k) => k; export const localDigits = (n) => String(n); export const getLang = () => 'en';`,
  http: `export const request = (u, i) => globalThis.__w.net(u, i || {}); export const header = (r, n) => (r.headers || {})[n.toLowerCase()];`,
  'anime/covers': `export const coversReady = async () => {}; export const coverFor = () => undefined; export const withCover = (a) => a;`,
  'anime/myLibrary': `const T = () => globalThis.__w.library; export const entry = (id) => T().get(id); export const edited = (x) => { T().set(x.id, x); }; export const noteRemote = (x) => { T().set(x.id, x); }; export const noteRemoved = (id) => { T().delete(id); };`,
  'anime/alProfile': `export const flushOps = async () => {};`,
  'library/profiles': `export const pk = (k) => k;`,
};
const built = new Map();   // (bundled once for each entry)
async function build(contents) {
  if (built.has(contents)) return built.get(contents);
  const r = await esbuild.build({ stdin: { contents, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'cjs', platform: 'neutral', target: ['es2022'], write: false, logLevel: 'error', plugins: [{ name: 'stubs', setup(b) {
    b.onResolve({ filter: /^\.\.?\// }, (a) => { const rel = path.relative(SRC, path.resolve(a.resolveDir, a.path)).replace(/\\/g, '/').replace(/\.ts$/, ''); return STUBS[rel] !== undefined ? { path: rel, namespace: 'stub' } : undefined; });
    b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'js' }));
  } }] });
  built.set(contents, r.outputFiles[0].text); return built.get(contents);
}
/** What AniList counts a query as: the fields at its top. */
const costOf = (q) => { let s = q.slice(q.indexOf('{') + 1, q.lastIndexOf('}')).replace(/"[^"]*"/g, ''); for (let was = ''; was !== s;) { was = s; s = s.replace(/\([^()]*\)/g, ' ').replace(/\{[^{}]*\}/g, ' '); } return Math.max(1, (s.replace(/\w+\s*:/g, ' ').match(/\w+/g) ?? []).length); };
/** A made-up show (its page's fields, few of them filled). */
const show = (id, more = {}) => ({ id, idMal: null, title: { romaji: `Show ${id}`, english: `Show ${id}`, native: null, userPreferred: `Show ${id}` }, synonyms: [], coverImage: { large: '', extraLarge: '', color: null }, bannerImage: null, format: 'TV', status: 'FINISHED', episodes: 12, duration: 24, season: 'FALL', seasonYear: 2026, startDate: { year: 2026, month: 10, day: 1 }, endDate: null, genres: ['Action'], averageScore: 70, popularity: 100, isAdult: false, siteUrl: `https://anilist.co/anime/${id}`, nextAiringEpisode: null, mediaListEntry: null, description: '', studios: { nodes: [{ id: 5, name: 'Test Studio' }] }, trailer: null, airingSchedule: { nodes: [] }, streamingEpisodes: [], externalLinks: [], relations: { edges: [] }, tags: [], stats: { statusDistribution: [], scoreDistribution: [] }, characters: { edges: [] }, recommendations: { nodes: [] }, ...more });
const many = (n, from = 1) => Array.from({ length: n }, (_, i) => show(from + i));

async function world(o = {}) {
  const LIMIT = o.limit ?? 30; const LAT = o.lat ?? 300;
  const w = { db: new Map(), settings: { anilistPending: {}, animeSource: o.source ?? 'anilist', animeAdult: false, anilistClientId: '' }, library: new Map(), entries: new Map(), log: [], refused: 0, saves: [], hang: () => false, lat: () => LAT, down: false, online: true, count: o.count ?? 'rolling' };
  // ---- the clock
  let now = Date.UTC(2026, 11, 23, 12, 0, 7); const t0 = now; let seq = 0; const T = new Map();
  w.now = () => now - t0;
  const set = (f, ms = 0, ...a) => { const id = ++seq; T.set(id, { at: now + Math.max(0, Number(ms) || 0), f: () => f(...a), id }); return id; };
  const every = (f, ms) => { const id = ++seq; const go = () => { T.set(id, { at: now + Math.max(1, ms), id, f: () => { go(); f(); } }); }; go(); return id; };
  const clear = (id) => { T.delete(id); };
  const flush = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };
  /** Goes on for `ms` of the made-up time. */
  w.run = async (ms) => { const until = now + ms; for (;;) { await flush(); let n = null; for (const x of T.values()) if (x.at <= until && (!n || x.at < n.at || (x.at === n.at && x.id < n.id))) n = x; if (!n) { now = until; return; } T.delete(n.id); now = Math.max(now, n.at); n.f(); } };
  /** Goes on until the promise has ended (`max` ms at most). */
  w.wait = async (p, max = 120000) => { let done = false; const from = now; p.then(() => { done = true; }, () => { done = true; }); await flush(); while (!done && now - from < max) await w.run(20); return done; };
  class FDate extends Date { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } }
  // ---- the made-up AniList
  const seen = []; let win = -1e12; let cnt = 0;
  const count = (cost) => {
    if (w.count === 'fixed') { if (now - win >= 60000) { win = now; cnt = 0; } cnt += cost; return cnt; }
    // (clumps: forgotten together, every ten seconds, 50 to 70 s after they were asked — as measured.)
    const keep = w.count === 'clumps' ? (x) => Math.floor(now / 10000) - Math.floor(x.at / 10000) < 7 : (x) => now - x.at < 60000;
    seen.splice(0, seen.length, ...seen.filter(keep)); seen.push({ at: now, cost }); return seen.reduce((a, x) => a + x.cost, 0);
  };
  /** Asked by something else on the same network. */
  w.others = (n) => { count(n); };
  w.answer = o.answer ?? (() => null);
  w.net = (url, init) => new Promise((ok, no) => {
    if (!String(url).startsWith('https://graphql.anilist.co')) { w.log.push({ at: now - t0, url: String(url) });
      // (Another host: refused, or as the test says — `{ ms, status, body }`, or 'hang'.)
      const x = o.other?.(String(url)); if (!x) { set(() => no(new Error('refused')), 5); return; }
      if (init.timeoutMs) set(() => no(new Error('timeout')), init.timeoutMs); if (x !== 'hang') set(() => ok({ status: x.status ?? 200, url, headers: {}, body: x.body ?? '' }), x.ms ?? 100); return; }
    const { query, variables: v = {} } = JSON.parse(init.body); const cost = costOf(query); const e = { at: now - t0, q: query, v, cost, mutation: /^\s*mutation/.test(query), auth: !!(init.headers || {}).Authorization }; w.log.push(e);
    const budget = set(() => { e.timeout = true; no(new Error('timeout')); }, init.timeoutMs ?? 1e9);
    if (w.down) { set(() => { clear(budget); no(new Error('connection refused')); }, 5); return; }
    if (w.hang(e)) { e.hung = true; return; }
    set(() => {
      clear(budget); const n = count(cost); e.done = now - t0; const headers = { 'x-ratelimit-limit': String(LIMIT), 'x-ratelimit-remaining': String(Math.max(0, LIMIT - n)) };
      if (n > LIMIT) { w.refused++; e.refused = true; ok({ status: 429, url, headers: { ...headers, 'retry-after': '60' }, body: JSON.stringify({ data: null, errors: [{ message: 'Too Many Requests.', status: 429 }] }) }); return; }
      ok({ status: 200, url, headers, body: JSON.stringify({ data: w.answer(query, v, e) ?? reply(w, query, v) }) });
    }, w.lat(e));
  });
  // ---- the page's own things
  const ls = new Map(Object.entries(o.storage ?? {})); const localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, x) => { ls.set(k, String(x)); }, removeItem: (k) => { ls.delete(k); }, key: (i) => [...ls.keys()][i] ?? null, get length() { return ls.size; } };
  if (o.linked !== false) { localStorage.setItem('kt.anilist.token', 'MADE-UP-TOKEN'); localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 9001, name: 'Test Viewer', scoreFormat: 'POINT_10' })); }
  const target = new EventTarget(); const nav = { get onLine() { return w.online; } };
  const window = { setTimeout: set, clearTimeout: clear, setInterval: every, clearInterval: clear, addEventListener: target.addEventListener.bind(target), removeEventListener: target.removeEventListener.bind(target), dispatchEvent: target.dispatchEvent.bind(target), localStorage, navigator: nav };
  w.window = window; w.localStorage = localStorage;
  globalThis.__w = w;   // (the stand-ins look here: one world at a time)
  const text = await build(o.entry ?? `export * as al from './anilist'; export * as detail from './anime/alDetail'; export * as lists from './anime/listCache';`);
  const m = { exports: {} };
  new Function('module', 'exports', 'window', 'localStorage', 'navigator', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'indexedDB', 'Image', text)(m, m.exports, window, localStorage, nav, set, clear, every, clear, FDate, o.indexedDB, class { set src(x) { void x; } });
  Object.assign(w, m.exports); return w;
}
/** AniList's answers, by what is asked for. */
function reply(w, q, v) {
  const withEntry = (id) => show(id, { mediaListEntry: w.entries.get(id) ?? null });
  if (/SaveMediaListEntry/.test(q)) { const e = { id: 70 + v.mediaId, status: v.status, progress: v.progress, score: v.score ?? 0, startedAt: v.startedAt ?? null, completedAt: v.completedAt ?? null }; w.entries.set(v.mediaId, e); w.saves.push({ at: w.now(), ...v }); return { SaveMediaListEntry: e }; }
  if (/MediaListCollection/.test(q)) return { MediaListCollection: { lists: [{ entries: many(6).map((m, i) => ({ id: 90 + i, status: 'CURRENT', progress: 2, score: 0, startedAt: null, completedAt: null, media: m })) }] } };
  if (/trending: Page/.test(q)) return { trending: { media: many(20) }, airing: { media: many(24, 20) }, season: { media: many(24, 40) }, top: { media: many(20, 60) }, movies: { media: many(20, 80) } };
  if (/GenreCollection/.test(q)) return { GenreCollection: ['Action'], MediaTagCollection: [] };
  if (/airingSchedules/.test(q)) return Object.fromEntries([...q.matchAll(/(\w+): Page/g)].map(([, k]) => [k, { pageInfo: { hasNextPage: false }, airingSchedules: k === 'p1' ? many(20).map((m, i) => ({ airingAt: 1 + i, episode: 5, media: m })) : [] }]));
  if (/Media\(id/.test(q) && !/threads/.test(q)) return { Media: withEntry(v.id) };
  if (/media\(id_in: \$ids/.test(q)) return { Page: { media: v.ids.map(withEntry) } };
  if (/studios\(/.test(q)) { const page = (n) => ({ studios: Array.from({ length: 50 }, (_, i) => ({ id: n * 100 + i, name: `Studio ${n * 100 + i}`, isAnimationStudio: true, favourites: 10, media: { nodes: [{ bannerImage: null, coverImage: { extraLarge: null, color: null } }] } })) }); const a = [...q.matchAll(/(\w+): Page\(page: (\d+)/g)]; return a.length ? Object.fromEntries(a.map(([, k, n]) => [k, page(Number(n))])) : { Page: page(1) }; }
  if (/threads\(/.test(q)) return { Page: { threads: [] } };
  const alias = [...q.matchAll(/(\w+): Page\(/g)].map((x) => x[1]); if (alias.length) return Object.fromEntries(alias.map((k) => [k, { media: many(1) }]));
  return { Page: { pageInfo: { hasNextPage: false }, media: many(12) } };
}
module.exports = { world, show, many, costOf };
