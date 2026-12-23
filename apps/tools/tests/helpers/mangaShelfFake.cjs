// For the Manga library's tests in node: the app's storage in memory, modules bundled and loaded, made-up works, and a
// made-up engine whose sources can be slow, be over their limit, ask for their page or fail.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', '..', 'src');
class Mem { constructor() { this.m = new Map(); } get length() { return this.m.size; } key(i) { return [...this.m.keys()][i] ?? null; } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } clear() { this.m.clear(); } }
globalThis.localStorage = new Mem(); globalThis.sessionStorage = new Mem();
let fails = 0, passes = 0;
const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '', (k, v) => (v instanceof Map ? [...v] : v instanceof Set ? [...v] : typeof v === 'bigint' ? String(v) : v))?.slice(0, 900)); if (c) passes++; else fails++; };
const done = () => { console.log(`\n${passes} ok, ${fails} failed`); process.exit(fails ? 1 : 0); };
/** Modules of src/manga in one bundle, so that they share their state; what may be shown is answered by the test
 *  (`globalThis.__adult`), the rest of policy.ts is its own. */
async function load(names) {
  const policy = { name: 'policy', setup(b) { b.onResolve({ filter: /^\.\/policy$/ }, () => ({ path: 'policy', namespace: 'fake' })); b.onLoad({ filter: /.*/, namespace: 'fake' }, () => ({ resolveDir: SRC, contents: "export * from './manga/policy.ts'; export const adultOn = () => !!globalThis.__adult; export const trimmed = (w) => w; export const mayShow = (w, place) => { (globalThis.__asked ??= new Set()).add(place); return (!w.adult || !!globalThis.__adult) && ![...(w.tags ?? []), ...(w.genres ?? [])].includes('Never'); }; export const sourcesAllowed = (l) => l.filter((s) => s.warning !== 'adult' || !!globalThis.__adult); export const onPolicyChange = () => () => {}; export const never = (w) => !!w.adult && [...(w.tags ?? []), ...(w.genres ?? [])].includes('Never'); export const own = { keys: () => new Set() }; export const isNever = never;", loader: 'js' })); } };
  const code = names.map((n) => `export * as ${n.replace(/.*\//, '')} from './${n.includes('/') ? n.replace(/^\.\//, '') : `manga/${n}`}';`).join('\n');
  const out = await esb.build({ stdin: { contents: code, resolveDir: SRC, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'error', loader: { '.woff2': 'empty', '.ttf': 'empty' }, plugins: [policy] });
  const m = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require); return m.exports;
}
const T0 = Date.UTC(2026, 11, 23, 12);
const work = (id, o = {}) => ({ key: `al:${id}`, ids: { al: id }, titles: [{ text: o.title ?? `Work ${id}`, kind: 'main', from: 'al' }], authors: [], format: 'manga', origin: 'ja', status: 'ongoing', genres: [], synopses: [], adult: false, editions: [{ id: 'main' }], sourceRefs: [{ sourceId: 's1', url: `/m/${id}`, edition: 'main', linkedBy: 'id' }], ...o, ...(o.titles ? {} : {}), title: undefined });
const entry = (id, o = {}, e = {}) => { const w = work(id, o); return { workKey: w.key, work: w, category: [], preferredGroups: [], readKeys: [], lang: 'en', addedAt: T0 - id * 1000, ...e }; };
const chapters = (from, to, o = {}) => { const out = []; for (let n = from; n <= to; n++) out.push({ url: `/c/${o.lang ?? ''}${n}`, name: `Chapter ${n}`, number: n, scanlator: o.group ?? 'Group A', at: (o.at ?? (() => T0 - (to - n) * 7 * 864e5))(n), ...(o.lang ? { lang: o.lang } : {}) }); return out; };
/** An engine whose sources answer as told: `lists['s1|/m/1']` a list, or a function (call number) that answers or throws. */
function engine(M, o = {}) {
  const E = { lists: {}, asked: [], live: 0, most: 0, perSource: new Map(), together: 0, src: (o.sources ?? [['s1', 'en'], ['s2', 'en'], ['s3', 'ar'], ['s4', 'all']]).map(([id, lang, more]) => ({ id, name: `Source ${id}`, lang, home: '', repo: 'r', pkg: `p.${id}`, version: 1, warning: 'safe', ownServer: false, supported: true, filters: false, prefs: false, latest: true, ...more })), wait: 1 };
  E.sources = async () => E.src; E.error = (kind, detail) => new M.engine.EngineError(kind, `said ${kind}`, detail);
  E.chapters = async (id, url, signal) => {
    const key = `${id}|${url}`; E.asked.push(key); const now = (E.perSource.get(id) ?? 0) + 1; E.perSource.set(id, now); E.together = Math.max(E.together, now); E.live++; E.most = Math.max(E.most, E.live);
    try { await new Promise((r) => setTimeout(r, E.wait)); if (signal?.aborted) throw new Error('aborted'); const l = E.lists[key]; const v = typeof l === 'function' ? l(E.asked.filter((x) => x === key).length) : l; if (!v) throw E.error('gone'); return await v; } finally { E.live--; E.perSource.set(id, E.perSource.get(id) - 1); }
  };
  return E;
}
/** A library in memory with the two calls the thinking parts need. */
function library(M, entries) {
  const L = { m: new Map(entries.map((e) => [e.workKey, e])), heard: new Set(), full: false }; const say = () => { for (const f of L.heard) f(); };
  L.all = () => [...L.m.values()]; L.get = (k) => L.m.get(k) ?? null; L.on = (f) => { L.heard.add(f); return () => L.heard.delete(f); };
  L.change = (list) => {
    if (L.full) return null; const was = new Map(list.map((c) => [c.key, L.m.get(c.key)]));
    for (const c of list) {
      if (c.gone) { L.m.delete(c.key); continue; } const old = L.m.get(c.key); if (!old && !c.work) continue; const e = { workKey: c.key, category: [], preferredGroups: [], readKeys: [], addedAt: T0, ...old, ...(c.work ? { work: c.work } : {}) };
      const m = M.known.marksIn(c.unread === 'all' ? [] : e.readKeys); for (const k of c.read ?? []) m.put(k); if (Array.isArray(c.unread)) for (const k of c.unread) m.put(k, false); e.readKeys = m.keys();
      for (const f of ['category', 'addedAt', 'lang', 'preferredGroups', 'readerPrefs']) if (c[f] !== undefined) e[f] = c[f]; if (c.last === null) delete e.last; else if (c.last) e.last = c.last; L.m.set(c.key, e);
    }
    say(); return () => { for (const [k, e] of was) if (e) L.m.set(k, e); else L.m.delete(k); say(); };
  };
  return L;
}
module.exports = { engine, library, SRC, ok, done, load, work, entry, chapters, T0, Mem };
