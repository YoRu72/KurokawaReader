// A made-up engine of manga sources (src/manga/engine.ts MangaEngine) for the tests: invented works, pages drawn as they
// are asked for, nothing fetched. It is one function that needs nothing around it, so it runs in node (`mangaFake()`) and
// in a page (`ctx.addInitScript(inject())`: it is `window.__ktMangaEngine` before the app starts). Each source is a case:
//   101 every chapter, two groups, volumes          105 the site wants to see the reader (needs-page) until openPage()
//   102 Arabic, chapters cut into parts             106 the publisher's: chapters kept elsewhere, or not free yet
//   103 slow                                        107 for adults
//   104 fails: the first try of anything, every     108 cannot be run here (unsupported)
//       search, and one chapter for good            109 a comic drawn as one long strip, numbers begun again per volume
// `f.set(id, {delay, fail, once, gate})` changes a source while a test runs; `f.calls` is what was asked, in order.
function mangaFake(opt) {
  const O = Object.assign({ delay: 0, slow: 400, started: true, day: 1700000000000 }, opt); const DAY = 86400000;
  const ID = { full: '101', parts: '102', slow: '103', broken: '104', gate: '105', shop: '106', night: '107', no: '108', strip: '2499283573021220109' };
  const state = {}; const calls = []; let up = O.started; const failed = new Set();
  const error = (kind, message, detail) => Object.assign(new Error(message || kind), { name: 'EngineError', kind, detail: detail || {} });
  const src = (id, name, lang, x) => Object.assign({ id, name, lang, home: 'https://' + name.toLowerCase().replace(/[^a-z]+/g, '-') + '.example', repo: 'https://repo.example/index.min.json', pkg: 'made.up.s' + id, version: 3, warning: 'safe', ownServer: false, supported: true, filters: true, prefs: false, latest: true }, x);
  const SOURCES = [src(ID.full, 'Paper Harbor', 'en', { prefs: true }), src(ID.parts, 'Marsa', 'ar'), src(ID.slow, 'Slow Tide', 'en'), src(ID.broken, 'Broken Pier', 'fr'), src(ID.gate, 'The Gatehouse', 'en'), src(ID.shop, 'Harbor Press', 'en', { warning: 'mixed' }), src(ID.night, 'Night Quay', 'en', { warning: 'adult' }), src(ID.no, 'Old Mole', 'es', { supported: false, why: 'too-old', latest: false }), src(ID.strip, 'Rooftop', 'en', { latest: false, filters: false })];
  // (Every work and name here is invented.)
  const lantern = { author: 'Mira Halden', artist: 'Mira Halden', altTitles: ['灯り通り', 'Lantern Street', 'شارع الفوانيس'], genres: ['Drama', 'Mystery'], status: 'Ongoing', description: 'A street that is lit by hand every evening, and the girl who inherits the last lamp key.' };
  const seq = (a, b, f) => Array.from({ length: b - a + 1 }, (_, i) => f(a + i)).reverse(); const at = (n) => O.day + n * 7 * DAY; const vol = (n) => String(Math.ceil(n / 5));
  const WORKS = {
    [ID.full]: [
      Object.assign({ url: '/m/lantern', title: 'Lantern Street', list: [
        { url: '/c/x', name: 'Extra: The Lamp Shop', scanlator: 'Harbor Scans', at: at(10) + DAY },
        ...seq(1, 24, (n) => ({ url: '/c/' + n, name: 'Vol.' + vol(n) + ' Ch.' + n + (n % 6 ? '' : ' - The Long Night'), number: n, volume: vol(n), scanlator: 'Harbor Scans', at: at(n), pages: 18 })),
        ...seq(1, 12, (n) => ({ url: '/q/' + n, name: 'Chapter ' + n, number: n, scanlator: 'Quick Quay', at: at(n) - DAY })),
        { url: '/c/12.5', name: 'Vol.3 Ch.12.5: Between Two Lamps', number: 12.5, volume: '3', scanlator: 'Harbor Scans', at: at(12) + 2 * DAY },
      ] }, lantern),
      Object.assign({ url: '/m/lantern-colour', title: 'Lantern Street (Colored)', list: seq(1, 5, (n) => ({ url: '/k/' + n, name: 'Chapter ' + n, number: n, scanlator: 'Harbor Scans', at: at(30 + n) })) }, lantern),
      { url: '/m/ninth', title: 'The Ninth Lamp', author: 'Jon Avery', genres: ['Oneshot'], status: 'Completed', description: 'One evening, one lamp.', list: [{ url: '/o/1', name: 'Oneshot', scanlator: 'Harbor Scans', at: at(2) }] },
      { url: '/m/days', title: 'Harbor Days', author: 'Lena Moss', status: 'Completed', list: seq(1, 12, (n) => ({ url: '/d/' + n, name: 'Chapter ' + n, number: n, at: at(n) })) },
    ],
    [ID.parts]: [Object.assign({ url: '/manga/fawanis', title: 'شارع الفوانيس' }, lantern, { altTitles: ['Lantern Street'], description: 'شارعٌ تُضاء مصابيحه باليد كل مساء، وفتاةٌ ترث آخر مفتاح.', genres: ['دراما', 'غموض'], status: 'مستمر', list: [
      { url: '/ch/13-1', name: 'الفصل 13 الجزء 1', scanlator: 'فريق المرسى', at: at(13) }, ...[3, 2, 1].map((p) => ({ url: '/ch/12-' + p, name: 'الفصل 12.' + p, scanlator: 'فريق المرسى', at: at(12) + p * DAY })), ...seq(1, 11, (n) => ({ url: '/ch/' + n, name: 'الفصل ' + n, scanlator: 'فريق المرسى', at: at(n) }))] })],
    [ID.gate]: [Object.assign({ url: '/g/lantern', title: 'Lantern Street', list: seq(1, 25, (n) => ({ url: '/g/' + n, name: 'Chapter ' + n, number: n, at: at(n) + 3 * DAY })) }, lantern)],
    [ID.shop]: [Object.assign({ url: '/s/lantern', title: 'Lantern Street', list: [{ url: '/s/26', name: 'Chapter 26', number: 26, access: 'locked', at: at(26) }, ...seq(1, 25, (n) => ({ url: 'https://harbor-press.example/read/' + n, name: 'Chapter ' + n, number: n, access: n < 4 ? 'open' : 'external', at: at(n) }))] }, lantern)],
    [ID.night]: [{ url: '/n/closing', title: 'After Closing', author: 'Anon', genres: ['Adult'], list: [{ url: '/n/1', name: 'Chapter 1', number: 1, at: at(1) }] }],
    [ID.strip]: [{ url: '/r/courier', title: 'Rooftop Courier', author: 'Seo Haneul', genres: ['Manhwa', 'Webtoon'], status: 'Hiatus', list: seq(1, 9, (n) => ({ url: '/r/' + n, name: 'Vol.' + Math.ceil(n / 3) + ' Chapter ' + (((n - 1) % 3) + 1), at: at(n) })) }],
  };
  WORKS[ID.slow] = WORKS[ID.full].slice(0, 1).map((w) => Object.assign({}, w, { url: '/t/lantern', list: w.list.slice(0, 6) })); WORKS[ID.broken] = WORKS[ID.slow].map((w) => Object.assign({}, w, { url: '/b/lantern' }));
  const INK = ['#3b4252', '#4c566a', '#5e81ac', '#43615c'];
  const page = (w, h, big, small) => 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '"><rect width="100%" height="100%" fill="#fff"/><rect x="24" y="24" width="' + (w - 48) + '" height="' + (h - 48) + '" fill="none" stroke="#222" stroke-width="6"/><rect x="24" y="' + h * 0.45 + '" width="' + (w - 48) + '" height="' + h * 0.3 + '" fill="' + INK[(big.length + small.length) % 4] + '"/><text x="50%" y="30%" text-anchor="middle" font-family="sans-serif" font-size="' + Math.min(w, h) / 5 + '">' + big + '</text><text x="50%" y="90%" text-anchor="middle" font-family="sans-serif" font-size="34">' + small + '</text></svg>');
  const cover = (w) => page(480, 720, w.title.slice(0, 1), w.title.replace(/[<&]/g, ''));
  const entry = (sourceId, w, whole) => { const o = { sourceId, url: w.url, title: w.title, cover: cover(w) }; if (whole) for (const k of ['author', 'artist', 'description', 'genres', 'status', 'altTitles']) if (w[k]) o[k] = w[k]; return o; };
  const wait = (ms, signal) => new Promise((ok, no) => { if (signal && signal.aborted) { no(Object.assign(new Error('cancelled'), { name: 'AbortError' })); return; } const t = setTimeout(ok, ms); if (signal) signal.addEventListener('abort', () => { clearTimeout(t); no(Object.assign(new Error('cancelled'), { name: 'AbortError' })); }, { once: true }); });
  // Every call goes through here: noted, delayed, and refused the way its source is.
  async function via(what, sourceId, arg, signal, give) {
    calls.push({ what, sourceId, arg }); const s = Object.assign({}, state[sourceId]); if (!up) throw error('no-engine', 'not started');
    await wait(s.delay != null ? s.delay : sourceId === ID.slow ? O.slow : O.delay, signal);
    if (s.once) { state[sourceId].once = null; throw error(s.once, 'made to fail once', s.once === 'limited' ? { retryAfter: 1 } : {}); } if (s.fail) throw error(s.fail, 'made to fail', s.fail === 'limited' ? { retryAfter: 30 } : {});
    const S = SOURCES.find((x) => x.id === sourceId); if (!S) throw error('gone', 'no such source'); if (!S.supported) throw error('unsupported', S.why);
    if (sourceId === ID.gate && s.gate !== 'open') throw error('needs-page', 'the site wants to see the reader', { url: S.home + '/', ua: 'made-up' });
    if (sourceId === ID.broken) { if (what === 'search') throw error('source-error', 'the page is not as expected'); const k = what + arg; if (!failed.has(k)) { failed.add(k); throw error('network', 'connection reset'); } if (what === 'pages' && /\/20$/.test(arg)) throw error('gone', 'HTTP 404'); }
    return JSON.parse(JSON.stringify(give()));
  }
  const works = (id) => WORKS[id] || []; const find = (id, url) => { const w = works(id).find((x) => x.url === url); if (!w) throw error('gone', 'HTTP 404'); return w; };
  const list = (id, all, n) => ({ items: all.slice((n - 1) * 20, n * 20).map((w) => entry(id, w)), more: all.length > n * 20 });
  return {
    ID, calls, WORKS, set(id, x) { state[id] = Object.assign({}, state[id], x); }, asked: (what, id) => calls.filter((c) => c.what === what && (!id || c.sourceId === id)).length,
    async start(progress) { calls.push({ what: 'start' }); for (const p of [0.2, 0.6, 1]) { await wait(O.delay); if (progress) progress(p); } if (O.broken) throw error('crashed', 'the engine did not start'); up = true; },
    async stop() { up = false; }, async sources() { if (!up) throw error('no-engine', 'not started'); return JSON.parse(JSON.stringify(SOURCES)); },
    popular: (id, n, signal) => via('popular', id, n, signal, () => list(id, works(id), n)), latest: (id, n, signal) => via('latest', id, n, signal, () => list(id, works(id).slice().reverse(), n)),
    search: (id, q, n, filters, signal) => via('search', id, q, signal, () => { const t = q.trim().toLowerCase(); return list(id, works(id).filter((w) => [w.title].concat(w.altTitles || []).some((x) => x.toLowerCase().includes(t))), n); }),
    async filters(id) { calls.push({ what: 'filters', sourceId: id }); return [{ kind: 'header', name: 'Filters are not used with a search by name' }, { kind: 'separator', name: '' }, { kind: 'select', name: 'Order', values: ['Popular', 'Newest'], state: 0 }, { kind: 'text', name: 'Author', state: '' }, { kind: 'check', name: 'Finished', state: false }, { kind: 'sort', name: 'Sort', values: ['Title', 'Views'], state: { index: 1, ascending: false } }, { kind: 'group', name: 'Genres', fields: ['Drama', 'Mystery', 'Sports'].map((name) => ({ kind: 'tri', name, state: 0 })) }]; },
    details: (id, url, signal) => via('details', id, url, signal, () => entry(id, find(id, url), true)), chapters: (id, url, signal) => via('chapters', id, url, signal, () => find(id, url).list),
    pages: (id, url, signal) => via('pages', id, url, signal, () => {
      const w = works(id).find((x) => x.list.some((c) => c.url === url)); const c = w && w.list.find((x) => x.url === url); if (!c) throw error('gone', 'HTTP 404'); if (c.access === 'locked') throw error('locked', 'not free yet'); if (c.access === 'external') throw error('gone', 'kept elsewhere', { url: c.url });
      const n = c.pages || 6; const strip = id === ID.strip; return Array.from({ length: n }, (_, i) => ({ index: i, src: strip ? page(800, 2600, String(i + 1), c.name) : i === 3 ? page(1600, 1200, '4–5', c.name) : page(800, 1200, String(i + 1), c.name) }));
    }),
    async prefs(id) { return id === ID.full ? [{ key: 'q', kind: 'list', title: 'Picture quality', values: [{ value: 'hi', label: 'High' }, { value: 'lo', label: 'Low' }], value: (state[id] && state[id].q) || 'hi' }, { key: 'nsfw', kind: 'switch', title: 'Hide blurred', value: false }, { key: 'host', kind: 'text', title: 'Address', summary: 'Only when the site has moved', value: '' }, { key: 'langs', kind: 'multi', title: 'Languages', values: [{ value: 'en', label: 'English' }, { value: 'ar', label: 'العربية' }], value: ['en'] }] : []; },
    async setPref(id, key, value) { calls.push({ what: 'setPref', sourceId: id, arg: key }); state[id] = Object.assign({}, state[id], { [key]: value }); },
    async openPage(id, url) { calls.push({ what: 'openPage', sourceId: id, arg: url }); await wait(O.delay); state[id] = Object.assign({}, state[id], { gate: 'open' }); },
  };
}
module.exports = { mangaFake, inject: (opt) => `window.__ktMangaEngine = (${mangaFake.toString()})(${JSON.stringify(opt ?? {})});` };
