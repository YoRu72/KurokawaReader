// A made-up engine of manga sources (src/manga/engine.ts MangaEngine) for the tests: invented works, pages drawn as they
// are asked for, nothing fetched. It is one function that needs nothing around it, so it runs in node (`mangaFake()`) and
// in a page (`ctx.addInitScript(inject())`: it is `window.__ktMangaEngine` before the app starts). Each source is a case:
//   101 every chapter, two groups, volumes          105 the site wants to see the reader (needs-page) until openPage()
//   102 Arabic, chapters cut into parts             106 the publisher's: chapters kept elsewhere, or not free yet
//   103 slow                                        107 for adults
//   104 fails: the first try of anything, every     108 cannot be run here (unsupported)
//       search, and one chapter for good            109 a comic drawn as one long strip, numbers begun again per volume
// `f.set(id, {delay, fail, once, gate})` changes a source while a test runs; `f.calls` is what was asked, in order.
// A site's own check, on any source: `f.set(id, {check})` with 'lists' (every call waits), 'pictures' (only the pages'
// pictures), 'never' (passed, and still refused); `lasts: 3` is a pass good for three calls; `person: 'closes'` or
// 'other' is a reader who closes the page, or takes another extension; 'skips' and 'stops' press the page's own buttons;
// 'waits' leaves the page up until `f.person('passes' | 'closes' | 'other' | 'skips' | 'stops')`. What a pass leaves is
// kept like a browser keeps it, under a domain: all of the site (`.site.example`), a blog's own host on a shared one, or
// `f.set(id, {on: 'one.site.example'})`; every source it reaches is let in. `tells`: the engine says which domain it was.
// `asks: { kind, who, asks }`: which check it is. `f.stop([{ host, why, sourceIds, until }])`: sites with nothing to pass.
// Repositories: two built in and one for a server of one's own; these links answer a look, in their own ways:
//   https://manga.example.org/index.min.json         twelve extensions, nine of them new
//   https://github.com/someone/shelf                  found at the branch `repo`
//   https://unsigned.example/index.min.json          no signature      https://quiet.example/index.pb    no answer
//   `f.turnKey(url)` has a repository signed by somebody else from now on.
// Options: `home` (a server of the reader's own), `twin` (one extension with a source for everyone and one for adults), `many: n` (n more extensions), `sources`, `repos` (lists of a test's own).
function mangaFake(opt) {
  const O = Object.assign({ delay: 0, slow: 400, started: true, day: 1700000000000 }, opt); const DAY = 86400000;
  const ID = { full: '101', parts: '102', slow: '103', broken: '104', gate: '105', shop: '106', night: '107', no: '108', strip: '2499283573021220109' };
  const state = {}; const calls = []; let up = O.started; const failed = new Set();
  const error = (kind, message, detail) => Object.assign(new Error(message || kind), { name: 'EngineError', kind, detail: detail || {} });
  const src = (id, name, lang, x) => Object.assign({ id, name, lang, home: 'https://' + name.toLowerCase().replace(/[^a-z]+/g, '-') + '.example', repo: 'https://repo.example/index.min.json', pkg: 'made.up.s' + id, version: 3, warning: 'safe', ownServer: false, supported: true, filters: true, prefs: false, latest: true }, x);
  const HOME = '110', SHELF = 'https://manga.example.org/index.min.json', KEY = (n) => ('8f3a91c2' + n.toString(16).padStart(2, '0')).padEnd(60, 'b4e7') + '07c1';
  const SOURCES = [src(ID.full, 'Paper Harbor', 'en', { prefs: true }), src(ID.parts, 'Marsa', 'ar'), src(ID.slow, 'Slow Tide', 'en'), src(ID.broken, 'Broken Pier', 'fr'), src(ID.gate, 'The Gatehouse', 'en'), src(ID.shop, 'Harbor Press', 'en', { warning: 'mixed' }), src(ID.night, 'Night Quay', 'en', { warning: 'adult' }), src(ID.no, 'Old Mole', 'es', { supported: false, why: 'too-old', latest: false }), src(ID.strip, 'Rooftop', 'en', { latest: false, filters: false })];
  if (O.home) SOURCES.push(src(HOME, 'Shelfside', 'all', { home: '', ownServer: true, prefs: true, repo: 'own', pkg: 'made.up.own' }));
  if (O.many) { const L = ['en', 'ja', 'es', 'pt-BR', 'ar', 'tr', 'id', 'zh', 'fr', 'ko'], A = ['Amber', 'Birch', 'Cinder', 'Delta', 'Ember', 'Fern', 'Glade', 'Hollow', 'Iris', 'Juniper'], B = ['Pages', 'Scans', 'Quay', 'Shelf', 'Press', 'House', 'Corner', 'Lane']; for (let i = 0; i < O.many; i++) SOURCES.push(src(String(5000 + i), A[i % 10] + ' ' + B[(i >> 3) % 8] + ' ' + (i + 1), i % 3 ? 'en' : L[(i / 3 | 0) % 10], { pkg: 'made.up.m' + i, warning: i % 11 === 5 ? 'adult' : 'safe', icon: 'https://icons.example/' + i + '.png' })); }
  if (O.twin) SOURCES.push(src('120', 'Twin Lamps', 'en', { pkg: 'made.up.twin', warning: 'mixed', prefs: true }), src('121', 'Twin Lamps After Dark', 'fr', { pkg: 'made.up.twin', warning: 'adult', prefs: true }));
  if (O.sources) SOURCES.splice(0, SOURCES.length, ...O.sources);
  const langsOf = (l) => [...new Set(l.map((x) => x.lang))];
  const REPOS = (O.repos || [{ id: 'harbor', name: 'Harbor Lists', url: 'https://repo.example/index.min.json' }, { id: 'pier', name: 'Pier 12', url: 'https://pier.example/index.pb', extensions: 40, adult: 6, only: 5, onlyAdult: 2, langs: ['en', 'fr'] }, { id: 'own', name: 'Shelfside', url: 'https://own.example/index.min.json', extensions: 1, adult: 0, langs: ['all'], ownServer: true }])
    .map((x, i) => Object.assign({ builtIn: true, on: true, key: KEY(i + 1), extensions: SOURCES.length, adult: SOURCES.filter((y) => y.warning === 'adult').length, only: 0, onlyAdult: 0, langs: langsOf(SOURCES), at: Date.now() - (i + 1) * 3600000 }, x));
  const shelf = () => Array.from({ length: 12 }, (_, i) => src(String(900 + i), 'Shelf ' + (i + 1), i % 2 ? 'ar' : 'en', { pkg: 'made.up.shelf' + i, warning: i === 11 ? 'adult' : 'safe' }));
  const LOOKS = {
    [SHELF]: { name: 'My repository', key: KEY(9), extensions: 12, adult: 1, langs: ['ar', 'en'], fresh: 9, freshAdult: 1, replaces: 3, replacesAdult: 1, replaced: ['Paper Harbor', 'Marsa'] },
    'https://raw.githubusercontent.com/someone/shelf/repo/index.min.json': { name: 'Someone\u2019s shelf', key: KEY(10), extensions: 3, adult: 0, langs: ['en'], fresh: 0, freshAdult: 0 },
  };
  let shown = null; const lost = new Map(); const waits = new Map(); const tell = () => { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('mangaWaiting')); };
  const hostOf = (u) => { try { return new URL(u).host; } catch (e) { return ''; } };
  function look(url) {
    const L = LOOKS[url]; if (L) return Object.assign({ url }, JSON.parse(JSON.stringify(L)), REPOS.find((x) => x.url === url) ? { has: REPOS.find((x) => x.url === url).id } : {});
    if (/unsigned/.test(url)) throw error('untrusted', 'no signing key is named', { repo: 'unsigned' }); if (/quiet/.test(url)) throw error('network', 'no answer', { repo: 'no-answer' });
    throw error(/github|manga\.example/.test(url) ? 'gone' : 'source-error', 'not a list of extensions', { repo: 'not-a-repo' });
  }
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
  const cover = (w) => w.cover || page(480, 720, w.title.slice(0, 1), w.title.replace(/[<&]/g, ''));
  const entry = (sourceId, w, whole) => { const o = { sourceId, url: w.url, title: w.title, cover: cover(w) }; if (whole) for (const k of ['author', 'artist', 'description', 'genres', 'status', 'altTitles']) if (w[k]) o[k] = w[k]; return o; };
  const wait = (ms, signal) => new Promise((ok, no) => { if (signal && signal.aborted) { no(Object.assign(new Error('cancelled'), { name: 'AbortError' })); return; } const t = setTimeout(ok, ms); if (signal) signal.addEventListener('abort', () => { clearTimeout(t); no(Object.assign(new Error('cancelled'), { name: 'AbortError' })); }, { once: true }); });
  // Every call goes through here: noted, delayed, and refused the way its source is.
  async function via(what, sourceId, arg, signal, give) {
    calls.push({ what, sourceId, arg }); const s = Object.assign({}, state[sourceId]); if (!up) throw error('no-engine', 'not started');
    await wait(s.delay != null ? s.delay : sourceId === ID.slow ? O.slow : O.delay, signal);
    if (s.once) { state[sourceId].once = null; throw error(s.once, 'made to fail once', s.once === 'limited' ? { retryAfter: 1 } : {}); } if (s.fail) throw error(s.fail, 'made to fail', s.fail === 'limited' ? { retryAfter: 30 } : {});
    const S = SOURCES.find((x) => x.id === sourceId); if (!S) throw error('gone', 'no such source'); if (!S.supported) throw error('unsupported', S.why);
    const check = s.check || (sourceId === ID.gate ? 'lists' : ''), host = hostOf(S.home) || S.name;
    const wait1 = () => { const w = waits.get(host) || { host, url: S.home + '/', sourceIds: [], since: Date.now(), check: s.asks }; if (!w.sourceIds.includes(sourceId)) w.sourceIds.push(sourceId); waits.set(host, w); tell(); };
    if (check === 'never' || (check === 'lists' && s.gate !== 'open')) { wait1(); throw error('needs-page', 'the site wants to see the reader', { url: S.home + '/', ua: 'made-up', check: s.asks }); }
    if (check === 'pictures' && what === 'pages' && s.gate !== 'open') { wait1(); return give().map((p) => Object.assign({}, p, { src: 'data:image/png;base64,#needs-page' })); }
    if (check && s.lasts != null) { state[sourceId].lasts = s.lasts - 1; if (s.lasts <= 1) state[sourceId] = Object.assign({}, state[sourceId], { gate: 'shut', lasts: null }); }
    if (sourceId === ID.broken) { if (what === 'search') throw error('source-error', 'the page is not as expected'); const k = what + arg; if (!failed.has(k)) { failed.add(k); throw error('network', 'connection reset'); } if (what === 'pages' && /\/20$/.test(arg)) throw error('gone', 'HTTP 404'); }
    return JSON.parse(JSON.stringify(give()));
  }
  const works = (id) => WORKS[id] || []; const find = (id, url) => { const w = works(id).find((x) => x.url === url); if (!w) throw error('gone', 'HTTP 404'); return w; };
  const list = (id, all, n) => ({ items: all.slice((n - 1) * 20, n * 20).map((w) => entry(id, w)), more: all.length > n * 20 });
  return {
    ID, calls, WORKS, opt: O, set(id, x) { state[id] = Object.assign({}, state[id], x); }, asked: (what, id) => calls.filter((c) => c.what === what && (!id || c.sourceId === id)).length,
    async start(progress) { calls.push({ what: 'start' }); for (const p of [0.2, 0.6, 1]) { await wait(O.delay); if (progress) progress(p); } if (O.broken) throw error('crashed', 'the engine did not start'); up = true; },
    async stop() { up = false; }, async sources() { calls.push({ what: 'sources' }); if (!up) throw error('no-engine', 'not started'); if (O.noSources) throw error('network', 'no list of sources'); const off = REPOS.filter((x) => !x.on || (x.error && x.error.kind === 'key-changed')); return JSON.parse(JSON.stringify(SOURCES.filter((x) => !off.some((y) => y.id === x.repo || y.url === x.repo)))); },
    popular: (id, n, signal) => via('popular', id, n, signal, () => list(id, works(id), n)), latest: (id, n, signal) => via('latest', id, n, signal, () => list(id, works(id).slice().reverse(), n)),
    /* (As sites do: a dash is a dash and a quote a quote, however it is written.) */
    search: (id, q, n, filters, signal) => { const plain = (x) => x.toLowerCase().replace(/[\u2010-\u2015]/g, '-').replace(/[\u2018\u2019]/g, "'"); return via('search', id, q, signal, () => { const t = plain(q.trim()); return list(id, works(id).filter((w) => [w.title].concat(w.altTitles || []).some((x) => plain(x).includes(t))), n); }); },
    async filters(id) { calls.push({ what: 'filters', sourceId: id }); return [{ kind: 'header', name: 'Filters are not used with a search by name' }, { kind: 'separator', name: '' }, { kind: 'select', name: 'Order', values: ['Popular', 'Newest'], state: 0 }, { kind: 'text', name: 'Author', state: '' }, { kind: 'check', name: 'Finished', state: false }, { kind: 'sort', name: 'Sort', values: ['Title', 'Views'], state: { index: 1, ascending: false } }, { kind: 'group', name: 'Genres', fields: ['Drama', 'Mystery', 'Sports'].map((name) => ({ kind: 'tri', name, state: 0 })) }]; },
    details: (id, url, signal) => via('details', id, url, signal, () => entry(id, find(id, url), true)), chapters: (id, url, signal) => via('chapters', id, url, signal, () => find(id, url).list),
    pages: (id, url, signal) => via('pages', id, url, signal, () => {
      const w = works(id).find((x) => x.list.some((c) => c.url === url)); const c = w && w.list.find((x) => x.url === url); if (!c) throw error('gone', 'HTTP 404'); if (c.access === 'locked') throw error('locked', 'not free yet'); if (c.access === 'external') throw error('gone', 'kept elsewhere', { url: c.url });
      const n = c.pages || 6; const strip = id === ID.strip; return Array.from({ length: n }, (_, i) => ({ index: i, src: strip ? page(800, 2600, String(i + 1), c.name) : i === 3 ? page(1600, 1200, '4–5', c.name) : page(800, 1200, String(i + 1), c.name) }));
    }),
    async prefs(id) {
      if (id === HOME) { const v = state[id] || {}; return [{ key: 'ADDRESS', kind: 'text', title: 'Address', summary: 'The address of your server', value: v.ADDRESS || '' }, { key: 'USER', kind: 'text', title: 'Username', value: v.USER || '' }, { key: 'PASS', kind: 'text', title: 'Password', value: '', secret: true, kept: !!v.PASS }]; }
      return id === ID.full ? [{ key: 'q', kind: 'list', title: 'Picture quality', values: [{ value: 'hi', label: 'High' }, { value: 'lo', label: 'Low' }], value: (state[id] && state[id].q) || 'hi' }, { key: 'nsfw', kind: 'switch', title: 'Hide blurred', value: false }, { key: 'host', kind: 'text', title: 'Address', summary: 'Only when the site has moved', value: '' }, { key: 'langs', kind: 'multi', title: 'Languages', values: [{ value: 'en', label: 'English' }, { value: 'ar', label: 'العربية' }], value: ['en'] }] : [];
    },
    async setPref(id, key, value) { calls.push({ what: 'setPref', sourceId: id, arg: key, value }); state[id] = Object.assign({}, state[id], { [key]: value }); },
    async openPage(id, url, words) {
      calls.push({ what: 'openPage', sourceId: id, arg: url, words }); await wait(O.delay); let who = (state[id] || {}).person; if (who === 'silent') throw error('network', 'no answer');
      if (who === 'waits') { who = await new Promise((f) => { shown = f; }); shown = null; } if (who === 'closes') return { passed: false }; if (who === 'other') return { passed: false, other: true }; if (who === 'skips' || who === 'stops') return { passed: false, chose: who.slice(0, 4) };
      const s = state[id] || {}, S = SOURCES.find((x) => x.id === id), host = hostOf(url) || hostOf(S.home) || S.name, shared = /\.(blogspot\.com|vercel\.app)$/.test(host); const on = s.on || (shared ? host : '.' + host.split('.').slice(-2).join('.'));
      const in1 = (h) => (on[0] === '.' ? ('.' + h).endsWith(on) : h === on); state[id] = Object.assign({}, s, { gate: 'open' }); for (const x of SOURCES) if (in1(hostOf(x.home) || x.name)) state[x.id] = Object.assign({}, state[x.id], { gate: 'open' });
      if (s.check !== 'never') { for (const h of [...waits.keys()]) if (in1(h) || h === host) waits.delete(h); tell(); } return Object.assign({ passed: true }, s.tells ? { on: [on] } : {});
    },
    async closePage() { calls.push({ what: 'closePage' }); if (shown) shown('closes'); }, person(what) { const up = !!shown; if (up) shown(what); return up; }, pageUp: () => !!shown,
    async repos() { calls.push({ what: 'repos' }); if (!up) throw error('no-engine', 'not started'); if (O.noRepos) throw error('crashed', 'no answer'); return JSON.parse(JSON.stringify(REPOS)); },
    async lookRepo(url, signal) { calls.push({ what: 'lookRepo', arg: url }); await wait(O.delay, signal); return look(url); },
    async addRepo(url, key, replace) {
      calls.push({ what: 'addRepo', arg: url, key, replace }); await wait(O.delay); const L = look(url); if (L.key !== key) throw error('untrusted', 'signed with another key now', { repo: 'key-changed' });
      const id = 'own-' + hostOf(url), back = lost.get(id); lost.delete(id); const at = REPOS.findIndex((x) => x.id === id); const R = back && back.key === key ? back : { id, name: L.name, url, builtIn: false, on: true, key, extensions: L.extensions, adult: L.adult, only: L.fresh, onlyAdult: L.freshAdult, langs: L.langs };
      delete R.error; R.at = Date.now(); if (at >= 0) REPOS[at] = R; else { REPOS.push(R); if (url === SHELF) SOURCES.push(...shelf().map((x) => Object.assign(x, { repo: id }))); } return JSON.parse(JSON.stringify(R));
    },
    async removeRepo(id) { calls.push({ what: 'removeRepo', arg: id }); const i = REPOS.findIndex((x) => x.id === id); if (i < 0 || REPOS[i].builtIn) throw error('gone', 'not one of the reader\u2019s own'); lost.set(id, REPOS.splice(i, 1)[0]); for (let k = SOURCES.length; k--;) if (SOURCES[k].repo === id) SOURCES.splice(k, 1); },
    async setRepo(id, x) { calls.push({ what: 'setRepo', arg: id, on: x.on }); await wait(O.delay); if (O.noSet) throw error('crashed', 'not kept'); REPOS.find((y) => y.id === id).on = x.on; },
    turnKey(url) { LOOKS[url].key = 'c04e77d1' + KEY(77).slice(8, 60) + '92aa'; const x = REPOS.find((y) => y.url === url); if (x) x.error = { kind: 'key-changed', message: 'signed with another key now' }; },
    async waiting() { return JSON.parse(JSON.stringify([...waits.values()])); },
    async stopped() { return JSON.parse(JSON.stringify(O.stopped || [])); }, stop(l) { O.stopped = l; tell(); },
    async forgetSite(host) { calls.push({ what: 'forgetSite', arg: host }); for (const S of SOURCES) if ((hostOf(S.home) || S.name) === host && state[S.id]) state[S.id].gate = 'shut'; },
  };
}
module.exports = { mangaFake, inject: (opt) => `window.__ktMangaEngine = (${mangaFake.toString()})(${JSON.stringify(opt ?? {})});` };
