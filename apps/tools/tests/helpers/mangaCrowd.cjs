// A made-up engine with as many extensions as the real lists have together (three thousand, in forty languages), for what
// is asked of them by itself. It knows what every question costs a phone: an extension that is not on the device is fetched,
// checked and loaded with the first question (`fetched`, in order), whoever asked it and whether he still waits or not.
// Every crowd has ids of its own (`e.id(number)`), so that nothing learned of one is known of the next.
// `works`: { [source, by its number from 1]: { title, url?, author?, to?: 100, from?: 1, cover?: true, lang? } }.
const LANGS = Object.entries({ en: 900, all: 110, ar: 60, es: 300, 'pt-BR': 300, id: 220, fr: 180, vi: 150, ru: 110, 'zh-Hans': 100, 'zh-Hant': 60, ko: 70, ja: 90, tr: 70, it: 50, de: 40, th: 40, pl: 25, uk: 15, fi: 10, sv: 8, nl: 8, cs: 8, hu: 8, ro: 8, el: 8, bg: 7, hr: 7, sr: 7, da: 6, nb: 6, fa: 5, hi: 5, ms: 5, tl: 5, ca: 5, he: 4, bn: 4, my: 3, mn: 3 });
let crowds = 0;
function crowd(o = {}) {
  const from = 10_000 * ++crowds, real = (n) => String(from + Number(n)), works = Object.fromEntries(Object.entries(o.works ?? {}).map(([n, w]) => [real(n), w])), list = [], calls = [], fetched = [], here = new Set((o.here ?? []).map(real)), asked = new Set(), running = new Set(); let cut = 0, most = 0, id = 0;
  // (In the order of a real list: languages mixed, not one after the other.)
  const left = LANGS.map(([l, n]) => [l, o.only && !o.only.includes(l) ? 0 : Math.round(n * (o.part ?? 1))]), all = left.reduce((n, [, x]) => n + x, 0); let turn = 0;
  while (list.length < all) { const [l, n] = left[turn++ % left.length]; for (let i = 0; i < Math.ceil(n / 60) && list.filter((s) => s.lang === l).length < n; i++) { const x = real(++id); list.push({ id: x, name: `Shelf ${String(id).padStart(4, '0')}`, lang: l, home: `https://shelf-${x}.example`, repo: 'https://repo.example/index.min.json', pkg: `made.up.${x}`, version: 1, warning: 'safe', ownServer: false, supported: true, filters: false, prefs: false, latest: true, ...(here.has(x) ? { known: true } : {}) }); } }
  const wait = (ms, signal) => new Promise((ok, no) => { const stop = () => { clearTimeout(t); cut++; no(Object.assign(new Error('cancelled'), { name: 'AbortError' })); }; if (signal?.aborted) return stop(); const t = setTimeout(ok, ms); signal?.addEventListener('abort', stop); });
  const fold = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), entry = (x, w, whole) => ({ sourceId: x, url: w.url ?? `/w/${x}`, title: w.title, ...(whole && w.author ? { author: w.author } : {}), ...(w.cover ? { cover: `https://shelf-${x}.example/c.jpg` } : {}) });
  const via = async (what, x, arg, signal, give) => { calls.push({ what, id: x, arg, at: Date.now() }); asked.add(x); if (!here.has(x)) { here.add(x); fetched.push(x); } running.add(calls.length); const me = calls.length; most = Math.max(most, running.size); try { await wait(o.delay ?? 3, signal); } finally { running.delete(me); } if (o.fail?.(x)) throw Object.assign(new Error('x'), { name: 'EngineError', kind: o.fail(x), detail: {} }); return give(works[x]); };
  const chapters = (w) => Array.from({ length: (w.to ?? 100) - (w.from ?? 1) + 1 }, (_, i) => { const n = (w.from ?? 1) + i; return { url: `${w.url ?? '/w'}/${n}`, name: `Chapter ${n}`, number: n, at: 1.4e12 + n * 864e5 }; }).reverse();
  return {
    calls, fetched, id: real, asked, here, list, running, get cut() { return cut; }, get most() { return most; }, of: (l) => list.filter((s) => s.lang === l).map((s) => String(Number(s.id) - from)), langs: () => { const n = {}; for (const x of asked) { const l = list.find((s) => s.id === x).lang; n[l] = (n[l] ?? 0) + 1; } return n; },
    sources: async () => list.map((s) => ({ ...s })), start: async () => undefined, stop: async () => undefined, filters: async (x) => { await via('filters', x, '', undefined, () => null); return []; }, popular: async () => ({ items: [], more: false }), latest: async () => ({ items: [], more: false }), prefs: async () => [],
    search: (x, q, page, _f, signal) => via('search', x, q, signal, (w) => ({ items: w && q && (fold(w.title).includes(fold(q)) || fold(q).includes(fold(w.title))) ? [entry(x, w)] : [], more: false })),
    details: (x, u, signal) => via('details', x, u, signal, (w) => { if (!w) throw Object.assign(new Error('x'), { name: 'EngineError', kind: 'gone', detail: {} }); return entry(x, w, true); }), chapters: (x, u, signal) => via('chapters', x, u, signal, (w) => (w ? chapters(w) : [])),
  };
}
/** The page around it for plain node: storage, a document that can be hidden, and an address. */
function page(hash = '#/manga') {
  class Mem { constructor() { this.m = new Map(); } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } key(i) { return [...this.m.keys()][i] ?? null; } get length() { return this.m.size; } }
  globalThis.localStorage = new Mem(); globalThis.sessionStorage = new Mem(); globalThis.__meta = new Map(); globalThis.window = Object.assign(new EventTarget(), { setTimeout, clearTimeout, kurokawaTools: { http: async () => { throw new Error('no address is asked'); } } }); globalThis.location = { hash, href: 'http://127.0.0.1/' };
  globalThis.document = Object.assign(new EventTarget(), { visibilityState: 'visible', documentElement: { classList: { contains: () => false } } }); require('node:events').setMaxListeners(0, globalThis.window, globalThis.document); globalThis.matchMedia = (q) => ({ matches: !/min-width|pointer: fine/.test(q), addEventListener() {} });
  return { go(h) { globalThis.location.hash = h; globalThis.window.dispatchEvent(new Event('hashchange')); }, back() { globalThis.window.dispatchEvent(new Event('kt:returned')); }, hide(on) { globalThis.document.visibilityState = on ? 'hidden' : 'visible'; globalThis.document.dispatchEvent(new Event('visibilitychange')); } };
}
const DB = `export const uid = () => 'c' + (globalThis.__n = (globalThis.__n ?? 0) + 1); export const db = { getMeta: async (k) => globalThis.__meta.get(k), setMeta: async (k, v) => { globalThis.__meta.set(k, structuredClone(v)); }, deleteMeta: async (k) => { globalThis.__meta.delete(k); } }; export const STAMPED = /(?!)/; export const openMeta = async () => { throw new Error('no database'); };`;
/** The section's own modules, bundled for node (`more`: further exports). */
async function modules(names, more = '') {
  const path = require('node:path'), esb = require('esbuild'); const out = await esb.build({ bundle: true, target: ['es2022'], write: false, logLevel: 'error', format: 'esm', platform: 'neutral', define: { 'import.meta.url': '"http://127.0.0.1/"' }, loader: Object.fromEntries(['.woff2', '.ttf', '.css', '.png', '.wasm'].map((x) => [x, 'empty']).concat([['.svg', 'text']])),
    stdin: { contents: [...names.map((f) => `export * from './${f}';`), more].join('\n'), resolveDir: path.join(__dirname, '..', '..', 'src', 'manga'), loader: 'ts' }, plugins: [{ name: 'db', setup(b) { b.onResolve({ filter: /^\.\.?\/db$/ }, () => ({ path: 'db', namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: DB })); } }] });
  let nth = 0; return () => import('data:text/javascript;base64,' + Buffer.from(`/* ${++nth} */\n${out.outputFiles[0].text}`).toString('base64'));
}
module.exports = { crowd, page, modules, LANGS };
