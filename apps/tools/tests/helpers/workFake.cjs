// A made-up engine that answers with given chapter lists (src/manga/engine.ts MangaEngine): what the work's page is tried
// with. Like mangaFake.cjs it is one function that needs nothing around it, for node and for a page (`inject`). Each source:
//   { id, name, lang, works: [{ url, title, author?, lists: { en: [[1, 127]] }, groups?: { en: 'A' }, pages?: { en: { 2: 26 } }, vol?: { 1: '1' }, names?: { 1: '…' }, word?: 'Ep. ', shot?: true, chapters?: […] }], warning?, delay?, fail?, gate? }
// `f.set(id, {delay, fail, gate})` changes one while a test runs; `f.calls` is what was asked, in order.
function workFake(opt) {
  const O = Object.assign({ delay: 0, day: 1400000000000 }, opt); const DAY = 86400000, state = {}, calls = [];
  const error = (kind, detail) => Object.assign(new Error(kind), { name: 'EngineError', kind, detail: detail || {} });
  const sources = O.sources.map((s) => Object.assign({ home: 'https://' + s.id + '.example', repo: 'https://repo.example/index.min.json', pkg: 'made.up.' + s.id, version: 1, warning: 'safe', ownServer: false, supported: true, filters: 'none', prefs: false, latest: true, lang: 'en' }, s));
  const wait = (ms, signal) => new Promise((ok, no) => { const stop = () => no(Object.assign(new Error('cancelled'), { name: 'AbortError' })); if (signal && signal.aborted) return stop(); const t = setTimeout(ok, ms); if (signal) signal.addEventListener('abort', () => { clearTimeout(t); stop(); }); });
  const listOf = (w) => {
    if (w.chapters) return w.chapters; if (w.shot) return [{ url: w.url + '/1', name: 'Oneshot', scanlator: w.groups && w.groups.en, pages: w.pages && w.pages.en && w.pages.en[1], at: O.day }]; const out = [];
    for (const lang of Object.keys(w.lists)) for (const [a, b] of w.lists[lang]) for (let n = a; n <= b + 1e-9; n = Math.round((n + 1) * 100) / 100) {
      const v = w.vol && w.vol[n], g = w.groups && w.groups[lang], p = w.pages && w.pages[lang] && w.pages[lang][n], t = w.names && w.names[n];
      out.push(Object.assign({ url: w.url + '/' + lang + '/' + n, name: (v ? 'Vol.' + v + ' ' : '') + (w.word || 'Ch.') + n + (t ? ' - ' + t : ''), number: n, at: O.day + Math.round(n * 7) * DAY + (lang === 'en' ? 0 : 3 * DAY) }, v ? { volume: v } : {}, g ? { scanlator: g } : {}, p ? { pages: p } : {}, Object.keys(w.lists).length > 1 || w.tag ? { lang } : {}));
    }
    return out.reverse();
  };
  async function via(what, id, arg, signal, give) {
    calls.push({ what, sourceId: id, arg }); const s = sources.find((x) => x.id === id), x = Object.assign({}, s, state[id]); if (!s) throw error('gone'); await wait(x.delay != null ? x.delay : O.delay, signal);
    if (x.gate && x.gate !== 'open') throw error('needs-page', { url: s.home + '/', ua: 'made-up' }); if (x.fail) throw error(x.fail, x.fail === 'limited' ? { retryAfter: 30 } : {}); return JSON.parse(JSON.stringify(give(s)));
  }
  const fold = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); const entry = (id, w, whole) => Object.assign({ sourceId: id, url: w.url, title: w.title }, whole && w.author ? { author: w.author } : {}, whole && w.genres ? { genres: w.genres } : {}, w.cover ? { cover: w.cover } : {});
  const find = (s, url) => { const w = s.works.find((x) => x.url === url); if (!w) throw error('gone'); return w; };
  return {
    calls, sources: async () => JSON.parse(JSON.stringify(sources.map(({ works, delay, fail, gate, ...s }) => s))), all: sources, set(id, x) { state[id] = Object.assign({}, state[id], x); }, asked: (what, id) => calls.filter((c) => c.what === what && (!id || c.sourceId === id)).length,
    async start() { calls.push({ what: 'start' }); await wait(O.start || 0); if (O.broken) throw error('crashed'); }, async stop() {}, popular: async () => ({ items: [], more: false }), latest: async () => ({ items: [], more: false }),
    search: (id, q, n, filters, signal) => via('search', id, q, signal, (s) => ({ items: s.works.filter((w) => fold(w.title).includes(fold(q)) || fold(q).includes(fold(w.title))).map((w) => entry(id, w)), more: false })),
    filters: async () => [], details: (id, url, signal) => via('details', id, url, signal, (s) => entry(id, find(s, url), true)), chapters: (id, url, signal) => via('chapters', id, url, signal, (s) => listOf(find(s, url))),
    pages: async (id, arg) => { calls.push({ what: 'pages', sourceId: id, arg }); return [{ src: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="440"><rect width="300" height="440" fill="#fff"/></svg>') }]; }, prefs: async () => [], setPref: async () => undefined, async openPage(id) { calls.push({ what: 'openPage', sourceId: id }); state[id] = Object.assign({}, state[id], { gate: 'open' }); return { passed: true }; },
  };
}
const inject = (opt) => `window.__ktMangaEngine = (${workFake.toString()})(${JSON.stringify(opt)});`;
/** The case of one manga in six extensions under three names, from tests/data/manga/work.json. */
const caseOf = (F, k, name = (s) => `Source ${s}`) => F.lists[k].map((s) => ({ id: s.src, name: name(s.src), works: [{ url: `/${s.src}/${k}`, title: s.title ?? F.works[k].al.title.romaji, author: F.works[k].al.staff.edges[0].node.name.full, lists: s.lists, groups: s.groups, pages: s.pages, word: s.chapterWord ? 'Ep. ' : undefined, tag: true, ...(s.src === 'A' ? { vol: Object.fromEntries(Object.entries(F.works[k].agg).flatMap(([v, l]) => (v === 'none' ? [] : l.map((n) => [n, v])))) } : {}) }] }));
module.exports = { workFake, inject, caseOf };
