// What the page of one manga is made of, without the page: its chapters asked from every extension (src/manga/chapterFeed.ts)
// and put in rows, languages and uploads (src/manga/workRows.ts), and what the reader set for it (src/manga/workStore.ts).
// With the real lists of one manga that six extensions have under three names (tests/data/manga/work.json). In plain node;
// nothing leaves the machine.
const path = require('node:path'); const esb = require('esbuild'); const { workFake, caseOf } = require('./helpers/workFake.cjs'); const F = require('./data/manga/work.json'); const SRC = path.join(__dirname, '..', 'src', 'manga');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const same = (what, got, want) => ok(what, JSON.stringify(got) === JSON.stringify(want), { got, want });
class Mem { constructor() { this.m = new Map(); } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } key(i) { return [...this.m.keys()][i] ?? null; } get length() { return this.m.size; } }
globalThis.localStorage = new Mem(); globalThis.sessionStorage = new Mem(); globalThis.__meta = new Map(); let skew = 0; const now0 = Date.now.bind(Date); Date.now = () => now0() + skew;
globalThis.window = Object.assign(new EventTarget(), { setTimeout, clearTimeout, kurokawaTools: { http: async () => { throw new Error('no address is asked'); } } });
const DB = `const j = (v) => (v instanceof Blob ? v : structuredClone(v)); export const uid = () => 'c' + (globalThis.__n = (globalThis.__n ?? 0) + 1); export const db = { getMeta: async (k) => globalThis.__meta.get(k), setMeta: async (k, v) => { globalThis.__meta.set(k, j(v)); }, deleteMeta: async (k) => { globalThis.__meta.delete(k); } }; export const STAMPED = /(?!)/; export const openMeta = async () => { throw new Error('no database'); };`;
(async () => {
  const out = await esb.build({ stdin: { contents: ['workRows', 'workStore', 'chapterFeed', 'chapters', 'releases', 'readMarks', 'works', 'facts', 'library', 'prefs', 'workLoad', 'verTags', 'policy', 'jobs', 'knownRows'].map((f) => `export * from './${f}';`).join('\n'), resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, logLevel: 'error', loader: { '.woff2': 'empty', '.ttf': 'empty', '.css': 'empty', '.png': 'empty', '.svg': 'text', '.wasm': 'empty' }, define: { 'import.meta.url': '"http://127.0.0.1/"' }, plugins: [{ name: 'db', setup(b) { b.onResolve({ filter: /^\.\.?\/db$/ }, () => ({ path: 'db', namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: DB })); } }] });
  const M = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
  const workOf = (k) => { const x = F.works[k]; return M.buildWorks([M.alFacts(x.al, true), M.mdFacts(x.md, true)]).works[0]; };
  const run = (engine, work, o = {}) => new Promise((done, no) => { const seen = []; const feed = new M.ChapterFeed({ engine, work, ...o, on: (f) => { seen.push(f); o.on?.(f, feed); if (f.done && !o.stay) setTimeout(() => { if (!feed.now().done) return; feed.stop(); done({ f: feed.now(), seen, feed }); }, 400); } }); feed.start(o.start).catch(no); });
  const until = async (c, ms = 4000) => { const t = now0(); while (!c() && now0() - t < ms) await new Promise((r) => setTimeout(r, 20)); return c(); };

  /* ---- one manga, six extensions, three names ---- */
  const bj = workOf('bj'); const six = caseOf(F, 'bj'); const empty = { id: 'X', name: 'Source X', works: [{ url: '/x', title: 'Black Jack', author: 'Osamu Tezuka', lists: { en: [[1, 10]] } }] };
  let e = workFake({ sources: [...six, empty] }); let { f, seen } = await run(e, bj); const src = (id) => f.sources.find((s) => s.source.id === id); const row = (k) => M.rowOf(f.table, k);
  same('every extension that has it, under any of its names; another work of a like name is not it', f.sources.map((s) => `${s.source.id} ${s.state} ${s.count}`), ['A ok 381', 'B ok 127', 'C ok 127', 'D ok 127', 'E ok 33', 'F ok 5', 'X none 0']);
  same('how far each language goes', M.langSpans(f.table, ['ar', 'en'], M.strays(f.table, bj)).map((s) => [s.lang, s.first, s.last, s.count, s.missing]), [['en', 1, 127, 127, 0], ['es', 1, 127, 127, 0], ['vi', 1, 127, 127, 0]]);
  ok('shown as it comes, with how many of how many', seen.some((x) => x.asked < x.of && x.table.rows.length > 0) || seen[0].of === 7, seen.map((x) => [x.asked, x.of, x.table.rows.length]));
  const mir = M.mirrorsOf(f.table); const most = M.groupCounts(f.table); const taste = { languages: ['ar', 'en'], rows: f.table.rows, sources: f.sources.map((s) => s.source.id) }; const up = M.uploadsOf(M.ranked(row('n:2'), taste), mir);
  same('chapter 2: one row in English for five extensions, the same 26 pages; one each in Spanish and Vietnamese', up.map((u) => [u.lang, u.groups[0], u.pages, u.spots.map((s) => s.sourceId).join(''), u.same]).sort(), [['en', 'Manga Reborn (Ex-License)', 26, 'ABCE', true], ['en', null, null, 'D', false], ['es', 'Glénat Spain (Ex-Licenses)', null, 'A', false], ['vi', 'Cá Vàng Biết Bay', null, 'A', false]].sort());

  /* ---- the one opened by itself ---- */
  const c2 = (o) => { const c = M.smartPick(row('n:2'), { ...taste, ...o }); return c && [c.lang, c.groups[0] ?? null, c.releases[0].places[0].sourceId]; };
  same('nothing chosen yet: English (there is no Arabic), the first of his extensions', c2({}), ['en', 'Manga Reborn (Ex-License)', 'A']);
  same('an extension put first for this work is the one it is read from; the group read last wins', [c2({ first: ['D'] }), c2({ lang: 'es' }), c2({ before: { lang: 'en', groups: [], source: 'C' } })], [['en', null, 'D'], ['es', 'Glénat Spain (Ex-Licenses)', 'A'], ['en', null, 'C']]);
  same('a language nobody has it in: he is asked', M.smartPick(row('n:2'), { ...taste, lang: 'ar' }), null);

  /* ---- the list ---- */
  const none = new M.ReadMarks(), view = M.plainView(); const list = (o = {}) => M.listItems(f.table, { view, marks: none, marked: new Set(), downloaded: () => false, strays: M.strays(f.table, bj), ...o }); let l = list();
  same('newest first, under its volumes; a stray number after all of them, and no hole said before it', [l.shown, l.items.filter((i) => i.kind === 'volume').length, l.items.find((i) => i.kind === 'volume' && i.volume === '13')?.n, l.items.filter((i) => i.kind === 'gap').length, l.items.at(-1).key], [128, 14, 9, 0, 'n:243.5']);
  const old = new M.ReadMarks(); old.mark(f.table.rows.slice(0, 10), true, f.table); l = list({ marks: old, view: { ...view, up: true, filter: { unread: 1 } } }); same('only what is not read, oldest first', [l.shown, l.items.find((i) => i.kind === 'row').key], [118, 'n:11']);
  same('go to a chapter: itself, or the one before it', [M.findNumber(list().items, 12), M.findNumber(list().items, 130)].map((i) => list().items[i].key), ['n:12', 'n:127']); same('from one to another, whichever way', [M.between(list().items, 'n:5', 'n:9').length, M.between(list().items, 'n:9', 'n:5').length], [5, 5]);
  same('where to go on: the first; the one he is in; the next; all read', [M.onward(f.table, none, null), M.onward(f.table, none, { key: 'n:7', page: 4, pages: 22, releaseId: 'A|/x', done: false }), M.onward(f.table, old, { key: 'n:10', page: 21, pages: 22, releaseId: 'A|/x', done: true }), M.onward(f.table, new M.ReadMarks({ n: '1-300', o: ['n:243.5'] }), null)].map((x) => `${x.how} ${x.row.key} ${x.page ?? ''}`), ['start n:1 ', 'continue n:7 4', 'continue n:11 ', 'again n:1 ']);

  /* ---- an Arabic list that begins late and has holes ---- */
  const opm = workOf('opm'); const oe = workFake({ sources: caseOf(F, 'opm') }); oe.all[0].works[0].lists = { ...oe.all[0].works[0].lists, en: [[1, 200]] }; const o = (await run(oe, opm)).f; const ar = M.langSpans(o.table, ['ar']); same('Arabic first, how far, how many are missing', [ar[0].lang, ar[0].first, ar[0].last, ar[0].missing > 60], ['ar', 1, 246, true]);
  l = M.listItems(o.table, { view: { ...view, up: true }, marks: none, marked: new Set(), downloaded: () => false, lang: 'ar' }); const gaps = l.items.filter((i) => i.kind === 'gap'); same('its holes are said, and that another language has them', gaps.map((g) => [g.from, g.to, g.elsewhere]).slice(0, 3), [[3, 14, true], [16, 16, true], [18, 54, true]]);
  const late = M.listItems(o.table, { view: { ...view, up: true }, marks: none, marked: new Set(), downloaded: () => false, lang: 'en' }).items.at(-1); same('English stops at 200: said at the end', [late.kind, late.from, late.to], ['gap', 201, 246]);

  /* ---- a one-shot, and nothing at all ---- */
  const lb = workOf('lb'); const shot = (await run(workFake({ sources: [{ id: 'A', name: 'A', works: [{ url: '/l', title: 'Look Back', author: 'Tatsuki Fujimoto', shot: true, groups: { en: 'One' }, pages: { en: { 1: 143 } } }] }, { id: 'B', name: 'B', works: [{ url: '/l', title: 'Look Back', author: 'Tatsuki Fujimoto', lists: { en: [[1, 1]] } }] }] }), lb)).f;
  same('a one-shot is one row, whatever each calls it', [shot.table.rows.length, M.isSingle(lb, shot.table), M.uploadsOf(M.ranked(shot.table.rows[0], { languages: ['en'] })).length], [1, true, 2]);
  const no = (await run(workFake({ sources: [empty] }), lb)).f; same('nobody has it: said when everybody was asked', [no.table.rows.length, no.asked, no.of, no.done], [0, 1, 1, true]);

  /* ---- an entry for adults of the same name is not offered while 18+ is off ---- */
  const mixed = (genres) => ({ id: 'Y', name: 'Source Y', warning: 'mixed', works: [{ url: '/y', title: 'Look Back', genres, lists: { en: [[1, 3]] } }] }); const like = async (genres) => { globalThis.__meta.clear(); const x = (await run(workFake({ sources: [mixed(genres)] }), workOf('lb'))).f.sources[0]; return [x.state, x.maybe?.[0]?.title ?? null]; };
  same('one that cannot be told apart is asked about; one its genres call adult is not there', [await like(['Drama']), await like(['Drama', 'Hentai'])], [['maybe', 'Look Back'], ['none', null]]);

  /* ---- AniList, MangaDex and MangaBaka all away: a work an extension has opens by the extension alone ---- */
  globalThis.__meta.clear(); e = workFake({ sources: six }); globalThis.__ktMangaEngine = e; const away = async () => { throw new Error('away'); }; let alone; await M.loadWork('src:D|/D/bj', (x) => { alone = x.work; }, { signal: new AbortController().signal, net: away });
  same('its own page says what it is', [alone?.titles[0]?.text, alone?.authors?.[0]?.name ?? alone?.authors?.[0]], ['Give My Regards to Black Jack', 'Shuuhou Sato']); const only = (await run(e, alone)).f; ok('and every extension that has it under that name is found', only.table.rows.length >= 127 && ['A', 'D'].every((id) => only.sources.find((s) => s.source.id === id).state === 'ok'), only.sources.map((s) => [s.source.id, s.state, s.count]));
  let said; await M.loadWork('al:424242', () => { said = 'shown'; }, { signal: new AbortController().signal, net: away }).catch(() => { said = 'failed'; }); same('a work nobody told of cannot be shown: that is said', said, 'failed');

  /* ---- what goes wrong, and what is remembered ---- */
  globalThis.__meta.clear(); e = workFake({ sources: [six[0], { ...six[1], gate: 'shut' }, { ...six[2], fail: 'network' }, { ...six[3], delay: 300 }] }); let r = await run(e, bj, { stay: false }); const st = (x) => x.sources.map((s) => s.source.id + ' ' + s.state).join(', ');
  same('a site that wants to see him waits, a broken one is said, the rest is there', st(r.f), 'A ok, B check, C failed, D ok'); const asks = e.calls.length; r = await run(e, bj); same('opened again: nothing is asked but the two that had no answer', [e.calls.slice(asks).filter((c) => c.sourceId === 'A' || c.sourceId === 'D').length, r.seen[0].table.rows.length], [0, 127]);
  let page; page = new M.ChapterFeed({ engine: e, work: bj, on: (x) => { r.f = x; } }); await page.start(); await until(() => r.f.done); await page.letIn('B', (url) => e.openPage('B', url)); await until(() => r.f.sources.find((s) => s.source.id === 'B').state === 'ok'); ok('he passed the check: asked once more, its chapters come in', r.f.sources.find((s) => s.source.id === 'B').count === 127);
  M.useSource(bj, 'A', false); page.use(); await until(() => r.f.table.rows[0]?.releases.every((x) => x.places.every((p) => p.sourceId !== 'A'))); ok('switched off for this work: its chapters go at once', !M.langSpans(r.f.table).some((s) => s.lang === 'es')); M.preferSource(bj, 'A', true); page.use(); await until(() => M.langSpans(r.f.table).length === 3); ok('put first: on again, and first', M.setsOf(bj).first[0] === 'A' && !M.setsOf(bj).off); page.stop();
  skew += 8 * 864e5; const c0 = e.calls.length; await run(e, bj); ok('a week later the lists are asked for again', e.calls.slice(c0).some((c) => c.what === 'chapters' && c.sourceId === 'A') && !e.calls.slice(c0).some((c) => c.what === 'search' && c.sourceId === 'A'));

  /* ---- what is set for a work ---- */
  M.editSets(bj, { off: undefined, first: undefined }); M.editSets({ key: `md:${bj.ids.md[0]}`, ids: { md: bj.ids.md }, sourceRefs: [] }, { view: { ...view, by: 'date', filter: { unread: -1 } }, auto: true }); same('kept for this work only, found again under its better key', [M.viewOf(bj).by, M.viewOf(opm).by, M.setsOf(bj).auto], ['date', 'number', true]); M.setDefaultView({ ...view, up: true }); ok('as every work shows it', M.viewOf(opm).up && !M.viewOf(bj).up);

  /* ---- the small tags of a version ---- */
  const tag = (entry, v = {}, o) => M.versionTags({ edition: 'main', groups: [], marks: M.entryMarks(entry), ...v }, o).join(' ');
  same('said by the entry it is under, in many languages', ['X [Digital]', 'X【単行本】', 'X [RAW]', 'X (نسخة رسمية)', 'X - Official', 'One-Punch Man (Colored)', 'Raw Hero', 'Blue Period (2017)'].map((x) => tag(x)), ['digital', 'volume', 'raw', 'official', 'official', '', '', '']);
  same('by the upload, and by its edition', [tag('', { marks: ['publisher'] }), tag('', { marks: ['machine', 'paid'] }), tag('', { marks: ['paid'], open: false }), tag('', { edition: 'colour' }), tag('', { edition: 'fan-colour' }), tag('', { edition: 'other' }), tag('', { title: 'Colour' })], ['official', 'machine paid', '', 'colour', 'fan-colour', 'other', '']);
  same('a fan translation is said beside an official one only', [tag('', { groups: ['G'] }), tag('', { groups: ['G'] }, { beside: true }), tag('X (Official)', { groups: ['Viz'] }, { beside: true })], ['', 'fan', 'official']);
  const cut = ['X (Uncensored)', 'X [無修正]', 'X (بدون حجب)', 'X [Censored]']; same('nothing is said of what was cut while 18+ is off', cut.map((x) => tag(x)), ['', '', '', '']);
  const two = { key: 'n:1', number: 1, volume: 'none', order: 0, releases: [['A', 'X'], ['B', 'X (Uncensored)'], ['C', 'X']].map(([s, title], i) => ({ id: `${s}|/1`, lang: i === 2 ? 'ar' : 'en', groups: [`G${s}`], edition: 'main', access: 'open', covers: 'whole', pages: 40, marks: M.entryMarks(title), places: [{ sourceId: s, url: '/1' }] })) };
  const pickOf = () => M.smartPick(two, { ...M.habitOf(bj), languages: ['en'], sources: ['A', 'B'] }).releases[0].places[0].sourceId; M.preferUncensored(true); same('«Prefer uncensored» changes nothing while 18+ is off', [M.prefersUncensored(), pickOf()], [true, 'A']);
  M.setAdult(true); same('with it on it is said, and stands first', [cut.map((x) => tag(x)), pickOf()], [['uncensored', 'uncensored', 'uncensored', 'censored'], 'B']);
  same('but never before his own language', M.smartPick(two, { ...M.habitOf(bj), languages: ['ar', 'en'] }).lang, 'ar'); M.preferUncensored(false); same('not chosen: the usual order', pickOf(), 'A'); M.setAdult(false);

  /* ---- a long one ---- */
  const long = { rows: Array.from({ length: 1200 }, (_, i) => ({ key: `n:${i + 1}`, number: i + 1, volume: String(Math.ceil((i + 1) / 10)), order: i, releases: ['en', 'ar', 'es'].map((lang) => ({ id: `A|${lang}${i}`, lang, groups: ['G'], edition: 'main', access: 'open', covers: 'whole', places: [{ sourceId: 'A', url: `${lang}${i}` }] })) })), volumes: [], resets: false }; const t0 = performance.now(); l = M.listItems(long, { view, marks: none, marked: new Set(), downloaded: () => false }); M.langSpans(long); M.groupCounts(long); M.mirrorsOf(long); const ms = performance.now() - t0; ok(`1,200 chapters put in rows (${Math.round(ms)} ms)`, l.items.length === 1320 && ms < 250, ms);
  /* ---- the rows of a work nobody has given a chapter of yet ---- */
  const card = (o = {}) => ({ format: 'manga', sourceRefs: [], ...o }), keysIn = (t) => t && t.rows.map((r) => r.key); let k = M.knownRows(card({ chapters: 5 }));
  same('five chapters by the catalogue: five rows, with nobody behind them', [keysIn(k), k.guess, k.rows.flatMap((r) => r.releases).length], [['n:1', 'n:2', 'n:3', 'n:4', 'n:5'], true, 0]);
  k = M.knownRows(card({ chapters: 6 }), [{ volume: '1', chapters: ['1', '2', '2.5'] }, { volume: '2', chapters: ['3', '4'] }]); same('… with its volumes, and what stands in none of them after', k.rows.map((r) => [r.key, r.volume]), [['n:1', '1'], ['n:2', '1'], ['n:2.5', '1'], ['n:3', '2'], ['n:4', '2'], ['n:5', null], ['n:6', null]]);
  same('no number known, a one-shot, one of many parts: no rows are made up', [M.knownRows(card()), M.knownRows(card({ chapters: 12, format: 'oneshot' })), M.knownRows(card({ chapters: 12, sourceRefs: [{ sourceId: 'A', url: 'x', part: 2 }] }))], [null, null, null]);
  const first = M.onward(M.knownRows(card({ chapters: 5 })), { isRead: (r) => r.number <= 2, at: null }, null); same('… and where he goes on is told on them too', [first?.how, first?.row.key], ['continue', 'n:3']);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
