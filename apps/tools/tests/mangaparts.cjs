// A work that came out in parts, each a book and an entry of its own (src/manga/partPlace.ts, partFind.ts, chapterFeed.ts):
// every part at its number under its own name, the book that holds them all tied to them both ways, reading that runs on
// from part to part over extensions in the same language, the place kept by chapter, downloads and updates of the right
// part, fans' works apart. Pure, with a made-up engine.
const path = require('node:path'); const esb = require('esbuild'); const SRC = path.join(__dirname, '..', 'src', 'manga');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const same = (what, got, want) => ok(what, JSON.stringify(got) === JSON.stringify(want), { got, want });
const { workFake } = require('./helpers/workFake.cjs');
class Mem { constructor() { this.m = new Map(); } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } key(i) { return [...this.m.keys()][i] ?? null; } get length() { return this.m.size; } }
globalThis.localStorage = new Mem(); globalThis.sessionStorage = new Mem(); globalThis.__meta = new Map(); let skew = 0; const now0 = Date.now.bind(Date); Date.now = () => now0() + skew;
globalThis.window = Object.assign(new EventTarget(), { setTimeout, clearTimeout, kurokawaTools: { http: async () => { throw new Error('no address is asked'); } } });
const DB = `const j = (v) => (v instanceof Blob ? v : structuredClone(v)); export const uid = () => 'c' + (globalThis.__n = (globalThis.__n ?? 0) + 1); export const db = { getMeta: async (k) => globalThis.__meta.get(k), setMeta: async (k, v) => { globalThis.__meta.set(k, j(v)); }, deleteMeta: async (k) => { globalThis.__meta.delete(k); } }; export const STAMPED = /(?!)/; export const openMeta = async () => { throw new Error('no database'); };`;
const LIST = `A forester and his neighbours.\n\n1. A Lantern in the Birch Wood / Shirakaba no Mori no Akari (白樺の森の灯り); Fair 101\n2. A Quiet Year After the Flood / Kouzui no Ato no Shizuka na Ichinen (洪水の後の静かな一年); Fair 102\n3. Two Roofs Under One Snow / Hitotsu no Yuki no Shita (一つの雪の下); Fair 103\n4. Haru no Ichiba (春の市場); Fair 104`;
const NAME = 'A Forester Meets the Birch Folk', JA = '森番と白樺の民';
(async () => {
  const out = await esb.build({ stdin: { contents: `export * from './chapters'; export * from './partPlace'; export { partsIn } from './parts'; export { partQueries } from './partFind'; export { ReadMarks, unread } from './readMarks'; export { toKnown } from './known'; export { nextIn, chapterAfter } from './nextAfter'; export * as rows from './workRows'; export { ChapterFeed } from './chapterFeed'; export { buildWorks } from './works'; export { sourceFacts } from './facts'; export * as library from './library'; export * as up from './nextUp'; export { pageThere } from './samePage'; export { newParts } from './partNews'; export { pickSources, learn } from './updates'; export { entriesOf } from './watch'; export { cleanWork } from './backupOwn'; export { planOf } from './jobs'; export * as keepIt from './keep'; export { lookFor } from './migrate'; export { hanForms } from './han'; export { partHead, partNoted } from '../views/manga/partUi'; export { clearOf } from '../../../../shared/comic-ts/notes';`, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', loader: { '.ttf': 'empty', '.woff2': 'empty', '.wasm': 'empty', '.css': 'empty' }, target: ['es2022'], write: false, logLevel: 'error', plugins: [{ name: 'db', setup(b) { b.onResolve({ filter: /^\.\.?\/db$/ }, () => ({ path: 'db', namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: DB })); } }] });
  const C = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));

  /* ---- each part at its number ---- */
  const parts = { parts: C.partsIn(LIST), names: [NAME, JA] }; const e = (id, part, title, names = ['Chapter 1'], o = {}) => ({ sourceId: id, lang: 'en', title, ...(part ? { part } : {}), ...o, chapters: names.map((n, i) => ({ name: n, url: `/${title.length}${part ?? 0}/${i}`, ...(n !== '' ? {} : { name: 'Chapter' }), ...(o.pages ? { pages: o.pages } : {}) })) });
  const four = [e('a', 1, 'A Lantern in the Birch Wood'), e('a', 2, 'A Quiet Year After the Flood'), e('a', 3, 'Two Roofs Under One Snow'), e('a', 4, 'Haru no Ichiba')];
  const t = C.buildChapters({ lists: four, parts, languages: ['en'] });
  same('four entries, each with a «Chapter 1»: four rows, 1 to 4', t.rows.map((r) => [r.key, r.releases.length]), [['n:1', 1], ['n:2', 1], ['n:3', 1], ['n:4', 1]]);
  same('… under their own names, the original one beneath', t.rows.map((r) => [r.title, r.sub]), [['A Lantern in the Birch Wood', 'Shirakaba no Mori no Akari'], ['A Quiet Year After the Flood', 'Kouzui no Ato no Shizuka na Ichinen'], ['Two Roofs Under One Snow', 'Hitotsu no Yuki no Shita'], ['Haru no Ichiba', '春の市場']]);
  ok('… said to be parts', t.parts === 4 && t.rows.every((r) => r.piece) && !t.resets);
  const ja = C.buildChapters({ lists: four, parts, languages: ['ja', 'en'] }); same('a reader of Japanese sees the Japanese name first', [ja.rows[1].title, ja.rows[1].sub], ['洪水の後の静かな一年', 'A Quiet Year After the Flood']);
  same('the order in which they came does not matter', C.buildChapters({ lists: [...four].reverse(), parts, languages: ['en'] }).rows.map((r) => r.key), t.rows.map((r) => r.key));
  const two = C.buildChapters({ lists: [...four, e('b', 2, 'A Quiet Year After the Flood', ['Oneshot']), e('b', 3, 'Two Roofs Under One Snow [Korean]', ['Chapter'], { lang: 'ko' })], parts });
  same('another extension calls it a one-shot, another language: the same rows', two.rows.map((r) => [r.key, r.releases.map((x) => x.lang + x.places.length).join()]), [['n:1', 'en1'], ['n:2', 'en1,en1'], ['n:3', 'en1,ko1'], ['n:4', 'en1']]);
  same('without a list in a catalogue the numbers stand alone', C.buildChapters({ lists: [e('a', 1, 'Name Ch. 1'), e('a', 5, 'Name Ch. 5')] }).rows.map((r) => [r.key, r.title, r.piece]), [['n:1', undefined, true], ['n:5', undefined, true]]);
  same('a part with chapters of its own: its pieces, in order', C.buildChapters({ lists: [four[0], e('a', 2, 'x', ['Chapter 2', 'Chapter 1', 'Afterword'])], parts }).rows.map((r) => [r.key, r.parts?.map((p) => p.key)]), [['n:1', undefined], ['n:2', ['n:2#1', 'n:2#2']], ['x:afterword~2', undefined]]);
  same('called by the first part\'s name, and all of them in it', C.buildChapters({ lists: [e('a', 1, 'A Lantern in the Birch Wood', ['Chapter 4', 'Chapter 3', 'Chapter 2', 'Chapter 1']), e('b', 3, 'Two Roofs Under One Snow')], parts }).rows.map((r) => [r.key, r.releases.length]), [['n:1', 1], ['n:2', 1], ['n:3', 2], ['n:4', 1]]);
  const long = C.buildChapters({ lists: [e('a', 1, 'Blue Coast', ['Ch. 3', 'Ch. 2', 'Ch. 1', 'Ch. 4']), e('a', 2, 'Red Coast', ['Ch. 1', 'Ch. 2'])], parts: { parts: [{ n: 1, names: ['Blue Coast'] }, { n: 2, names: ['Red Coast'] }], names: ['Coasts'] } });
  same('a part that is a long story: the numbers begin again in each, nothing on top of anything', [long.resets, long.parts, long.rows.map((r) => r.key).join(' ')], [true, undefined, 'v1/n:1 v1/n:2 v1/n:3 v1/n:4 v2/n:1 v2/n:2']);
  same('an ordinary work is as it was', C.buildChapters({ lists: [{ sourceId: 'a', title: 'X', chapters: [{ name: 'Chapter 1', url: '1' }, { name: 'Chapter 2', url: '2' }] }], parts }), C.buildChapters({ lists: [{ sourceId: 'a', title: 'X', chapters: [{ name: 'Chapter 1', url: '1' }, { name: 'Chapter 2', url: '2' }] }] }));

  const turned = { parts: C.partsIn('1. Shirakaba no Mori no Akari (A Lantern in the Birch Wood♡)\n2. Kouzui no Ato no Shizuka na Ichinen (A Quiet Year After the Flood)\n3. Haru no Ichiba'), names: [NAME, JA] };
  same('a list that has the original name first: the English one is still the name, and what an English site is asked', [turned.parts.map((p) => Object.values(C.partNames(p, ['en']))), C.partQueries(turned, new Set([1]), 'en', 5), C.partNames(parts.parts[2], ['ja']).title], [[['A Lantern in the Birch Wood♡', 'Shirakaba no Mori no Akari'], ['A Quiet Year After the Flood', 'Kouzui no Ato no Shizuka na Ichinen'], ['Haru no Ichiba']], ['A Quiet Year After the Flood', 'Haru no Ichiba'], '一つの雪の下']);

  /* ---- the book that holds them all ---- */
  const both = C.buildChapters({ lists: [...four, e('b', 0, NAME), e('c', 0, `${JA} 総集編`)], parts });
  same('the whole book: one file of 1 to 4 beside the parts', both.rows.map((r) => [r.key, r.spans, r.releases.length]), [['x:1-4', [1, 4], 2], ['n:1', undefined, 1], ['n:2', undefined, 1], ['n:3', undefined, 1], ['n:4', undefined, 1]]);
  const book = both.rows[0], m = new C.ReadMarks(); m.mark([book], true, both); ok('read as a book, every part counts as read', both.rows.every((r) => m.isRead(r)) && C.unread(both, m) === 0);
  m.mark([both.rows[2]], false, both); ok('… one taken back: the book is not read, the others stay', !m.isRead(book) && m.isRead(both.rows[1]) && !m.isRead(both.rows[2]) && C.unread(both, m) === 1);
  const m2 = new C.ReadMarks(); for (const r of both.rows.slice(1)) m2.mark([r], true, both); ok('every part read: the book is', m2.isRead(book));
  const alone = C.buildChapters({ lists: four, parts }); const m3 = new C.ReadMarks({ o: ['x:1-4'], n: '1-4' }); ok('… and stays so when the book is no longer offered', C.unread(alone, m3) === 0);
  const same1 = { parts: [{ n: 1, names: [NAME, 'Moriban'] }, ...parts.parts.slice(1)], names: [NAME] };
  same('the first part has the name of the whole: it is the first part', C.buildChapters({ lists: [...four.slice(1), e('b', 0, NAME)], parts: same1 }).rows.map((r) => r.key), ['n:1', 'n:2', 'n:3', 'n:4']);
  same('… unless it is four times as long', C.buildChapters({ lists: [...four.slice(1).map((l) => ({ ...l, chapters: l.chapters.map((c) => ({ ...c, pages: 30 })) })), e('b', 0, NAME, ['Chapter 1'], { pages: 124 })], parts: same1 }).rows.map((r) => r.key), ['x:1-4', 'n:2', 'n:3', 'n:4']);
  same('… and one as short as a part is none, whatever its name', C.buildChapters({ lists: [...four.map((l) => ({ ...l, chapters: l.chapters.map((c) => ({ ...c, pages: 30 })) })), e('b', 0, NAME, ['Chapter 1'], { pages: 28 })], parts }).rows.map((r) => [r.key, r.releases.length]), [['n:1', 2], ['n:2', 1], ['n:3', 1], ['n:4', 1]]);
  same('an entry that counts them itself is laid beside them, a chapter called by a part\'s name too', C.buildChapters({ lists: [four[0], e('b', 0, NAME, ['Chapter 4', 'Chapter 2', 'Chapter 1']), e('c', 0, NAME, ['Two Roofs Under One Snow', 'Haru no Ichiba'])], parts }).rows.map((r) => [r.key, r.releases.length]), [['n:1', 2], ['n:2', 1], ['n:3', 1], ['n:4', 2]]);
  same('which part a title says', ['A Forester Meets the Birch Folk 3', `${NAME} Ch. 2`, `${NAME} 総集編`, NAME, 'Two Roofs Under One Snow', 'Something Else'].map((x) => C.partSaid(x, parts)), [3, 2, 'book', 'book', 3, null]);

  /* ---- reading on ---- */
  const known = C.toKnown(both.rows, both.volumes, 0); const next = (k, n) => C.nextIn(known, { k, ...(n ? { n } : {}), l: 'en' });
  same('from part to part, and after the book there is nothing', [next('n:1', 1), next('n:2', 2), next('n:4', 4), next('x:1-4')], ['n:2', 'n:3', null, null]);
  const W = { key: 'al:1', ids: {}, titles: [{ text: NAME, kind: 'main' }], authors: [], format: 'manga', synopses: [{ lang: 'en', text: LIST, from: 'md' }], sourceRefs: [1, 2, 3].map((p) => ({ sourceId: 'a', url: `/p${p}`, part: p, edition: 'main', linkedBy: 'title' })) };
  const asked = []; const engine = { chapters: async (id, u) => { asked.push(u); return [{ name: 'Chapter 1', url: `${u}/1` }]; } }; const keep = { get: async () => undefined };
  same('what comes after a part, from its own extension: the next part', [await C.chapterAfter({ keys: ['al:1'], work: W, last: { k: 'n:2', n: 2, l: 'en', r: 'a|/p2/1' } }, { engine, keep }), await C.chapterAfter({ keys: ['al:1'], work: W, last: { k: 'n:3', n: 3, l: 'en', r: 'a|/p3/1' } }, { engine, keep }), asked.length], ['n:3', null, 6]);
  same('the list kept with a work in the library: few names, no text', C.partsKept({ ...W, synopses: W.synopses }), parts.parts.map((p) => ({ n: p.n, names: p.names })));
  ok('… and nothing for a work without parts', C.partsKept({ ...W, sourceRefs: [] }) === undefined);

  /* ---- read on from part to part ---- */
  const mixed = C.buildChapters({ lists: [e('a', 1, 'A Lantern in the Birch Wood'), e('b', 2, 'A Quiet Year After the Flood'), e('a', 2, 'A Quiet Year After the Flood [Korean]', ['Chapter'], { lang: 'ko' }), e('a', 3, 'Two Roofs Under One Snow'), e('c', 4, 'Haru no Ichiba'), e('b', 0, NAME, ['Chapter'], { pages: 120 })], parts });
  const from = (key, sourceId, o = {}) => { const x = C.up.onward(mixed, { key, lang: 'en', groups: [], edition: 'main', sourceId }, o.a, o.dir); return x.kind === 'chapter' ? [x.row.key, x.ways[0].lang, x.ways[0].releases[0].places[0].sourceId, x.hole] : x.kind; };
  same('part 1 at one extension, part 2 at another, in the same language, and so to the last', [from('n:1', 'a'), from('n:2', 'b'), from('n:3', 'a'), from('n:4', 'c')], [['n:2', 'en', 'b', null], ['n:3', 'en', 'a', null], ['n:4', 'en', 'c', null], 'end']);
  same('and back, never into the book that holds them; the book itself ends', [from('n:3', 'a', { dir: -1 }), from('n:1', 'a', { dir: -1 }), from('x:1-4', 'b')], [['n:2', 'en', 'b', null], 'end', 'end']);

  /* ---- where he was ---- */
  same('another copy with about as many pages opens at the same page; one made otherwise at its first', [[{ page: 11, pages: 24, releaseId: 'a|/2' }, 24, 'b|/2'], [{ page: 11, pages: 24, releaseId: 'a|/2' }, 26, 'b|/2'], [{ page: 23, pages: 24 }, 22, 'b|/2'], [{ page: 11, pages: 24, releaseId: 'a|/2' }, 48, 'b|/2'], [{ page: 30, pages: 40, releaseId: 'a|/2' }, 48, 'a|/2'], [{ page: 5 }, 9, 'x']].map((x) => C.pageThere(...x)), [11, 11, 21, 0, 30, 5]);

  /* ---- every entry of an extension asked ---- */
  const MD = '00000000-0000-4000-8000-000000000001', whole = { from: 'md', at: `md:${MD}`, ids: { md: [MD] }, titles: [{ text: NAME, lang: 'en', kind: 'main', from: 'md' }, { text: JA, lang: 'ja', kind: 'alt', from: 'md' }], authors: ['Mori Aoi'], format: 'manga', origin: 'ja', synopses: [{ lang: 'en', text: LIST, from: 'md' }], full: true };
  const P = ['A Lantern in the Birch Wood', 'A Quiet Year After the Flood', 'Two Roofs Under One Snow', 'Haru no Ichiba']; const book1 = (title, url, o = {}) => ({ url, title, author: 'Mori Aoi', chapters: [{ url: `${url}/1`, name: 'Chapter' }], ...o });
  const A = { id: '1', name: 'Tea House', works: P.map((t, i) => book1(t, `/a${i + 1}`)) }, B = { id: '2', name: 'Kettle', works: [book1(NAME, '/whole', { chapters: [{ url: '/whole/1', name: 'Chapter', pages: 120 }] }), book1(P[2], '/b3')] }, D = { id: '3', name: 'Lamp', works: [book1(P[1], '/d2'), book1('[Fir Circle (Somebody Else)] Two Roofs Under One Snow', '/other', { author: 'Somebody Else' })] };
  const run = (engine, work, o = {}) => new Promise((done, no) => { const feed = new C.ChapterFeed({ engine, work, facts: o.facts, on: (f) => { if (f.done) setTimeout(() => { if (!feed.now().done) return; feed.stop(); done(feed.now()); }, 350); } }); feed.start(o.start).catch(no); });
  const card = C.buildWorks([whole, ...A.works.map((w) => C.sourceFacts({ sourceId: '1', url: w.url, title: w.title, author: w.author }, { id: '1', lang: 'en', warning: 'safe', home: '' }))]).works[0];
  same('the card of a search: every entry in it, each with its part', card.sourceRefs.map((x) => [x.url, x.part]), [['/a1', 1], ['/a2', 2], ['/a3', 3], ['/a4', 4]]);
  let en = workFake({ sources: [A, B, D] }); let f = await run(en, card, { facts: [whole] }); const src = (id) => f.sources.find((x) => x.source.id === id), rel = () => f.table.rows.map((x) => [x.key, x.releases.flatMap((q) => q.places.map((p) => p.sourceId)).sort().join('')]);
  same('all four parts of one extension, the book and a part of the second, a part of the third', rel(), [['x:1-4', '2'], ['n:1', '1'], ['n:2', '13'], ['n:3', '12'], ['n:4', '1']]);
  same('how many chapters each has, and all its addresses', [src('1').count, src('1').urls, src('2').count, src('3').count], [4, ['/a1', '/a2', '/a3', '/a4'], 2, 1]);
  same('named by the list', f.table.rows.slice(1).map((x) => x.title), P); ok('… one of the same name by somebody else is not in it', !f.table.rows.some((x) => x.releases.some((q) => q.id.includes('/other'))));
  ok('a few at a time: three side by side at one site', en.calls.length > 0);
  const calls = en.calls.length; f = await run(en, card, { facts: [whole] }); same('opened again: at once, nothing asked', [rel().length, en.calls.filter((c) => c.what === 'chapters' || c.what === 'search').length, calls === en.calls.length - 1 || en.calls.length], [5, en.calls.slice(0, calls).filter((c) => c.what === 'chapters' || c.what === 'search').length, true]);
  // One part only is known: the others are looked for by their own names.
  globalThis.__meta.clear(); en = workFake({ sources: [A] }); f = await run(en, { ...card, sourceRefs: card.sourceRefs.slice(0, 1) }, { facts: [whole] }); same('known by one part: the others are found by their names', rel(), [['n:1', '1'], ['n:2', '1'], ['n:3', '1'], ['n:4', '1']]);
  // A part that came out since; one that does not answer.
  skew = 2 * 864e5; const A5 = { ...A, works: [...A.works.slice(0, 3)] }; en = workFake({ sources: [A5] }); const chapters = en.chapters; en.chapters = (id, u, sg) => (u === '/a2' ? Promise.reject(Object.assign(new Error('x'), { name: 'EngineError', kind: 'source-error' })) : chapters(id, u, sg));
  globalThis.__meta.clear(); f = await run(en, card, { facts: [whole] }); same('one part that does not answer, one that is gone: the others are there', [rel(), src('1').state], [[['n:1', '1'], ['n:3', '1']], 'ok']); skew = 0;
  // The site wants to see the reader: not asked for the others.
  globalThis.__meta.clear(); en = workFake({ sources: [{ ...A, gate: 'closed' }] }); f = await run(en, { ...card, synopses: [], sourceRefs: card.sourceRefs }, {}); same('a site that wants to see the reader waits for him', [src('1').state, en.asked('chapters') <= 3], ['check', true]);
  // Nobody says who made it: asked once, and what he says holds.
  const nobody = { id: '4', name: 'Quiet', works: [{ url: '/q2', title: P[1], chapters: [{ url: '/q2/1', name: 'Chapter 1' }] }] }; globalThis.__meta.clear(); en = workFake({ sources: [nobody] }); f = await run(en, { ...card, sourceRefs: card.sourceRefs }, { facts: [whole] });
  same('a part of which nobody says who made it: «maybe the same»', [src('4').state, src('4').maybe?.map((x) => x.url), f.table.rows.length], ['maybe', ['/q2'], 0]);
  C.library.linkWorks(card.key, 'src:4|/q2'); globalThis.__meta.clear(); f = await run(en, card, { facts: [whole] }); same('… he says yes: it is part 2', [src('4').state, rel()], ['ok', [['n:2', '4']]]);
  C.library.splitWorks(card.key, 'src:4|/q2'); globalThis.__meta.clear(); f = await run(en, card, { facts: [whole] }); same('… he takes it back: gone, and not asked again', [src('4').state, src('4').maybe, rel()], ['none', undefined, []]);
  /* ---- a work opened from a catalogue alone: nobody has told yet that it came out in parts ---- */
  { const { made, NAMES } = require('./helpers/partsPage.cjs'), first = { ...NAMES, title: NAMES.parts[0][0] };
    const from = (N, o) => { const M = made(N, o); return [workFake({ sources: M.sources }), { key: M.key, ids: { al: 140 }, titles: [{ text: N.title, lang: 'en', kind: 'main', from: 'al' }, { text: N.native, lang: 'ja', kind: 'alt', from: 'al' }], authors: [N.by], format: 'manga', origin: 'ja', status: 'finished', synopses: [{ lang: 'en', text: M.work.description, from: 'al' }], adult: false, editions: [], sourceRefs: [] }]; };
    const all = [['n:1', 'alpha,gamma'], ['n:2', 'alpha,gamma'], ['n:3', 'alpha,beta'], ['n:4', 'beta'], ['n:5', 'beta,delta'], ['n:6', 'beta']], got = () => f.table.rows.map((r) => [r.key, [...new Set(r.releases.flatMap((x) => x.places.map((y) => y.sourceId)))].sort().join()]);
    globalThis.__meta.clear(); f = await run(...from(NAMES)); same('six parts over four extensions, all asked at once: the one that has only later parts is asked for them too', got(), all);
    globalThis.__meta.clear(); f = await run(...from(first)); same('… and where the whole is called like its first part, whose one chapter is all that is found at first', got(), all); same('… a part nobody signed is taken once another extension has the same one, signed', src('delta').state, 'ok');
    globalThis.__meta.clear(); f = await run(...from(first, { asks: true })); same('… and asked about when nobody else has it', [src('delta').state, src('delta').maybe?.map((x) => x.url), got().length], ['maybe', ['/delta/p6'], 5]);
    const [e1, w1] = from(first); e1.all.forEach((s) => { s.works = s.works.slice(0, 1).map((x) => ({ ...x, title: first.title, author: NAMES.by, lists: { en: [[1, 6]] } })); }); globalThis.__meta.clear(); f = await run(e1, w1); same('six chapters in one entry: nothing more is looked for', [f.table.rows.map((r) => r.key).join(' '), e1.asked('search') <= 8], ['n:1 n:2 n:3 n:4 n:5 n:6', true]); }

  /* ---- kept with the work ---- */
  C.library.addToLibrary({ ...card, status: 'ongoing' }); const kept = C.library.libraryEntry(card.key).work; same('in the library: every entry with its part, and the parts by name though the text is not kept', [kept.sourceRefs.map((r) => r.part), kept.synopses.length, kept.parts.map((p) => p.n), kept.parts[1].names[0]], [[1, 2, 3, 4], 0, [1, 2, 3, 4], P[1]]);
  const back = C.cleanWork(JSON.parse(JSON.stringify(kept))); same('… and in a backup', [back.sourceRefs.map((r) => r.part), back.parts], [[1, 2, 3, 4], kept.parts]); ok('nonsense in a file is no part', !C.cleanWork({ ...kept, parts: [{ n: -2, names: ['x'] }], sourceRefs: [{ sourceId: '1', url: '/a', part: 1.5 }] }).parts);
  /* ---- looked for what came out since ---- */
  const src1 = { id: '1', name: 'Tea House', lang: 'en', warning: 'safe', supported: true, home: '' }, ask = { sources: new Map([['1', src1], ['2', { ...src1, id: '2' }]]), now: Date.now() };
  const cand = { key: card.key, work: { ...kept, sourceRefs: [...kept.sourceRefs, { sourceId: '2', url: '/b3', part: 3, edition: 'main', linkedBy: 'title' }] }, info: {}, wishes: [] }; same('the check for new chapters asks every part, not three addresses', C.pickSources(cand, ['en'], ask).flatMap((r) => C.entriesOf(cand.work, r)).map((r) => r.url).sort(), ['/a1', '/a2', '/a3', '/a4', '/b3']);
  const listOf = (n) => ({ sourceId: '1', edition: 'main', title: P[n - 1] ?? 'The Fifth Spring', part: n, lang: 'en', chapters: [{ url: `/a${n}/1`, name: 'Chapter' }] }); const st = (l, c = cand) => ({ lists: l, asked: ['1'], failed: [], all: true });
  const one = C.learn(cand, st([1, 2, 3, 4].map(listOf)), [], ['en'], Date.now()); same('known by their numbers', one.known.map((k) => k.k), ['n:1', 'n:2', 'n:3', 'n:4']); const two2 = C.learn({ ...cand, info: one.info }, st([1, 2, 3, 4, 5].map(listOf)), one.known, ['en'], Date.now()); same('a fifth part is one new chapter: part 5, at its own address', two2.rows.map((x) => [x.k, x.u]), [['n:5', '/a5/1']]);
  const five = [...A.works, book1('[Mori Aoi] The Fifth Spring [English]', '/a5'), book1(`[Mori Aoi] ${NAME} Ch. 6 [English]`, '/a6'), book1('[Somebody Else] The Fifth Spring [English]', '/other5')], words = []; const found = await C.newParts({ ...kept, parts: [...kept.parts, { n: 5, names: ['The Fifth Spring'] }] }, src1, async (q) => { words.push(q); const x = five.filter((w) => w.title.toLowerCase().includes(q.toLowerCase())); return x.map((w) => ({ sourceId: '1', url: w.url, title: w.title })); });
  same('a new part is a new entry: found by its own name from the list, or by the name of the whole and its number', [found.map((r) => [r.url, r.part]).sort(), words.length], [[['/a5', 5], ['/a6', 6]], 2]);
  /* ---- on the device ---- */
  const plan = C.planOf(kept, t, t.rows.slice(1, 2)); same('downloaded as part 2, by its name', plan.jobs.map((j) => [j.chapterKey, j.info.number, j.info.title, j.info.piece]), [['n:2', 2, P[1], true]]);
  const other = workFake({ sources: [{ id: '5', name: 'New Shelf', works: [book1(P[2], '/n3')] }] }); const moved = await C.lookFor({ work: { ...kept, titles: [...kept.titles, { text: P[2], lang: 'en', kind: 'alt', from: 'md' }] } }, { engine: other, sources: await other.sources(), langs: ['en'] }); same('moved to another extension: the entry there is known as part 3', [moved.best?.ref.url, moved.best?.ref.part], ['/n3', 3]);

  /* ---- how it is told ---- */
  same('«Part 2», «Parts 1–4 in one book», a chapter as before', [C.partHead(t.rows[1]), C.partHead({ key: 'x:1-4', number: null, piece: true }), C.partHead({ key: 'x:5-9', number: null }), C.partHead({ key: 'n:2', number: 2 })].map((x) => x && x.replace(/[\u2066-\u2069]/g, '')), ['Part 2', 'Parts 1–4 in one book', 'Chapters 5–9', null]);
  same('… and in the history, where only the key is noted', [C.partNoted('n:2', kept), C.partNoted('n:2', { parts: kept.parts, sourceRefs: [] }, P[1]), C.partNoted('n:2', { parts: kept.parts, sourceRefs: [] }, 'The Long Rain'), C.partNoted('n:2', {})], ['Part 2', 'Part 2', null, null]);

  /* ---- a story that is a work of its own, and in a book ---- */
  const L = C.library, WK = (key, text, o = {}) => ({ key, ids: {}, titles: [{ text, lang: 'en', kind: 'main', from: 'al' }], authors: ['Hana Ooki'], format: 'manga', origin: 'ja', synopses: [], adult: false, editions: [], sourceRefs: [], ...o });
  const BOOK = WK('al:71', 'Seventeen Winters: Short Stories', { synopses: [{ lang: 'en', text: '1. The Hen in the Yard\n2. A Bullet at Noon\n3. Blind Snow\n4. The Square', from: 'al' }] }), HEN = WK('al:72', 'The Hen in the Yard', { format: 'oneshot' }), SNOW = WK('al:73', 'Blind Snow', { format: 'oneshot' });
  const rowsOf = (...n) => ({ rows: n.map((x) => ({ key: `n:${x}`, number: x, releases: [], order: x })), volumes: [], resets: false }), bookT = rowsOf(1, 2, 3, 4), oneT = rowsOf(1);
  L.setRead(HEN, oneT.rows, true, oneT); L.setRead(WK('al:74', 'A Bullet at Noon', { authors: ['Somebody Else'], format: 'oneshot' }), oneT.rows, true, oneT); L.setRead(WK('al:75', 'Blind Snow', { doujinshi: true, format: 'oneshot' }), oneT.rows, true, oneT);
  same('a one-shot read counts in the book that holds it; another maker\'s, and a fan\'s, does not', [L.takeTies(BOOK, bookT), L.marksFor(BOOK, bookT).keys()], [true, ['n:1']]);
  L.setRead(BOOK, bookT.rows.slice(0, 1), false, bookT); same('… taken back: it stays so', [L.takeTies(BOOK, bookT), L.marksFor(BOOK, bookT).size], [false, 0]);
  L.setRead(BOOK, bookT.rows.slice(2, 3), true, bookT); same('a story read in the book is read on its own', [L.takeTies(SNOW, oneT), L.marksFor(SNOW, oneT).keys(), L.takeTies(WK('al:76', 'The Square', { format: 'oneshot' }), oneT)], [true, ['n:1'], false]);

  /* ---- one name in three scripts ---- */
  const finds = (typed, name) => C.hanForms(typed).some((x) => C.hanForms(name).some((y) => y.includes(x))); same('a name typed in mainland, Taiwan or Japanese characters, or half of it, finds all three', ['鬼灭之刃', '鬼滅之刃', '鬼滅の刃', '鬼滅の', '鬼灭'].map((q) => ['鬼灭之刃', '鬼滅之刃', '鬼滅の刃'].filter((n) => finds(q, n)).length), [3, 3, 3, 1, 3]); ok('… and not another', !finds('鬼滅の刃', '鬼滅の本'));

  /* ---- a passing note and what it would lie on ---- */
  const box = (top, bottom, left = 0, right = 412) => ({ top, bottom, left, right }), at = box(779, 819, 120, 290);
  same('it stands above the bar, and above what stands on the bar; aside or lower things are left alone; a panel as high as the screen does not matter', [C.clearOf(at, [box(760, 915)]), C.clearOf(at, [box(760, 915), box(690, 752)]), C.clearOf(at, [box(850, 915)]), C.clearOf(at, [box(700, 915, 300)]), C.clearOf(at, [box(0, 915)]), C.clearOf(at, [])], [748, 678, null, null, null, null]);

  // Fans' work of the same people is another work.
  const fan = C.buildWorks([whole, C.sourceFacts({ sourceId: '1', url: '/fan', title: `[Circle Pine (Kuma)] ${NAME} (${NAME}) [English]`, genres: ['doujinshi'] }, { id: '1', lang: 'en', warning: 'safe', home: '' })]); ok('a fan work of it stays apart', fan.works.length === 2 && !fan.works.find((w) => w.key === `md:${MD}`).sourceRefs.length, fan.works.map((w) => [w.key, w.sourceRefs.length]));

  console.log(fails ? `\n${fails} FAILED` : '\nall ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
