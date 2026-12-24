// node tests/mangaorder.cjs: which upload of a chapter opens (src/manga/releaseOrder.ts), pure and in plain node: every
// step of the order on its own, with the word that says it decided; what may never be opened; a stand-in that changes no
// habit; and 200 made-up works with made-up tastes, where a tap, Continue, reading on (nextUp.ts) and a download (jobs.ts)
// have to name the same upload at the same extension, in whatever order the extensions answered. Then how long the
// longest piece of work is with 40 lists of 500 chapters (told, no fault). Every name is invented; nothing leaves the machine.
const path = require('node:path'); const esb = require('esbuild'); const SRC = path.join(__dirname, '..', 'src', 'manga');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 1500)); if (!c) fails++; };
const same = (what, got, want) => ok(what, JSON.stringify(got) === JSON.stringify(want), { got, want });
class Mem { constructor() { this.m = new Map(); } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } key(i) { return [...this.m.keys()][i] ?? null; } get length() { return this.m.size; } }
globalThis.localStorage = new Mem(); globalThis.sessionStorage = new Mem(); globalThis.window = Object.assign(new EventTarget(), { setTimeout, clearTimeout });
const DB = `const m = new Map(); export const uid = () => 'c1'; export const db = { getMeta: async (k) => m.get(k), setMeta: async (k, v) => { m.set(k, v); }, deleteMeta: async (k) => { m.delete(k); } }; export const STAMPED = /(?!)/; export const openMeta = async () => { throw new Error('no database'); };`;
(async () => {
  const out = await esb.build({ stdin: { contents: `export * from './chapters'; export * from './releaseOrder'; export { sourceMarks } from './releaseMarks'; export { onward, placesInOrder, waysToRead } from './nextUp'; export { planOf } from './jobs';`, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, logLevel: 'error', loader: { '.ttf': 'empty', '.woff2': 'empty', '.css': 'empty' }, plugins: [{ name: 'db', setup(b) { b.onResolve({ filter: /^\.\.?\/db$/ }, () => ({ path: 'db', namespace: 'stub' })); b.onResolve({ filter: /\/layoutRuntime$/ }, () => ({ path: 'layout', namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: a.path === 'db' ? DB : 'export const layoutNow = () => null, tidyOff = () => false, planTaskOf = async () => ({}), shellFs = async () => null, noteRelocated = () => {}, rootAvailable = async () => true;' })); } }] });
  const O = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
  const DAY = 86_400_000, T0 = 1.7e12; const span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  /** One extension's list: chapters `at`, and whatever else its uploads say. */
  const L = (sourceId, at, o = {}) => ({ sourceId, lang: o.lang ?? 'en', title: 'Foo', ...(o.edition ? { edition: o.edition } : {}), ...(o.marks ? { marks: o.marks } : {}), chapters: [...at].reverse().map((n) => ({ name: `${o.pre ?? ''}Chapter ${n}${o.post ?? ''}`, url: `/${sourceId}/${o.tag ?? ''}${n}`, at: T0 + n * 7 * DAY + (o.late ?? 0) * DAY, ...(o.by ? { scanlator: o.by } : {}), ...(o.pages ? { pages: typeof o.pages === 'function' ? o.pages(n) : o.pages } : {}), ...(o.access ? { access: o.access } : {}) })) });
  const table = (...lists) => O.buildChapters({ lists }); const row = (t, n) => O.rowOf(t, `n:${n}`);
  const src = (r) => r?.places[0].sourceId ?? null;
  /** The extensions in the order their uploads would be opened, and what decided. */
  const says = (t, n, taste = {}) => { const x = O.orderReleases(row(t, n), { languages: ['en'], rows: t.rows, ...taste }); return `${x.list.map(src).join('')} ${x.why.join(' ')}`.trim(); };

  /* ---- every step on its own ---- */
  const all = span(1, 9); const two = table(L('A', all, { by: 'Dock' }), L('B', all, { by: 'Quay' }));
  same('nothing to choose by: as the list has them, and nothing is said', says(two, 5), 'AB');
  same('opens: what may have to be paid for comes after what opens, even in his other language', says(table(L('A', all, { by: 'Dock', pre: '🔒 ' }), L('B', all, { by: 'Quay', lang: 'ar' })), 5, { languages: ['en', 'ar'] }), 'BA opens');
  same('… what is locked, elsewhere or gone is not there at all', says(table(L('A', all, { access: 'locked' }), L('B', all, { access: 'external' }), L('C', all, { by: 'UNAVAILABLE - Dock' }), L('D', all, { by: 'Quay' })), 5), 'D');
  same('language: the one he reads the work in; the same, then near', says(table(L('A', all, { lang: 'pt' }), L('B', all, { lang: 'pt-BR' }), L('C', all)), 5, { lang: 'pt-BR' }), 'BA language');
  same('… his first language, then the second; one nobody named last', says(table(L('A', all, { lang: 'all' }), L('B', all, { lang: 'ar' }), L('C', all), L('D', all, { lang: 'fr' })), 5, { languages: ['en', 'ar'] }), 'CBA language');
  same('edition: coloured only when he asks for it', [says(table(L('A', all, { edition: 'colour' }), L('B', all)), 5), says(table(L('B', all), L('A', all, { edition: 'colour' })), 5, { edition: 'colour' })], ['BA edition', 'AB edition']);
  same('answers: not from a site that waits for its check, nor from one that failed twice', [says(two, 5, { waiting: new Set(['A']) }), says(two, 5, { trouble: (s) => (s === 'A' ? 2 : 0) }), says(two, 5, { groups: ['Dock'], waiting: new Set(['A']) })], ['BA answers', 'BA answers', 'BA answers']);
  const cut = table(L('A', all, { by: 'Dock' }), { sourceId: 'B', lang: 'en', title: 'Foo', chapters: [5, 4].flatMap((n) => [2, 1].map((p) => ({ name: `Chapter ${n}.${p}`, url: `/B/${n}-${p}`, scanlator: 'Quay' }))) }, { sourceId: 'C', lang: 'en', title: 'Foo', chapters: [{ name: 'Chapter 5 Part 1', url: '/C/5-1', scanlator: 'Rush' }] });
  same('whole: half a chapter last, whoever made it; all its parts are a whole one', [says(cut, 5, { groups: ['Rush'] }), says(cut, 5, { groups: ['Quay'] })], ['ABBC whole farthest', 'BBAC whole chosen']);
  same('… a scrap of it too, even from his group; a group whose chapters are always short is read', [says(table(L('A', all, { by: 'Dock', pages: (n) => (n === 5 ? 3 : 20) }), L('B', all, { by: 'Quay', pages: 21 }), L('C', all, { by: 'Rush', pages: 19 })), 5, { groups: ['Dock'] }), says(table(L('A', all, { by: 'Dock', pages: 5 }), L('B', all, { by: 'Quay', pages: 21 }), L('C', all, { by: 'Rush', pages: 19 })), 5, { groups: ['Dock'] })].map((x) => x.at(0)), ['B', 'A']);
  const made = table(L('A', all, { by: 'MTL' }), L('B', span(4, 6), { by: 'Quay' })); same('… and a machine\'s translation, unless that is what he reads', [says(made, 5), says(made, 5, { chosen: [{ source: 'A' }] })], ['BA whole', 'AB chosen']);
  same('chosen by hand: a group, or an extension where nobody names a group; the last one said first', [says(two, 5, { groups: ['Quay'] }), says(table(L('A', all), L('B', all)), 5, { chosen: [{ source: 'B' }] }), says(two, 5, { chosen: [{ source: 'B' }], groups: ['Dock'] }), says(two, 5, { chosen: [{ group: 'Quay scans' }, { source: 'A' }] })], ['BA chosen', 'BA chosen', 'BA chosen', 'BA chosen']);
  same('home: the group he reads the work in, then its extension', [says(two, 5, { home: { groups: ['Quay'], source: 'X' } }), says(two, 5, { home: { groups: ['Rush'], source: 'B' } }), says(two, 5, { home: { groups: [], source: 'B' } })], ['BA home', 'BA home', 'BA home']);
  same('before: only where home has nothing', [says(two, 5, { before: { groups: ['Quay'], source: 'B' } }), says(two, 5, { home: { groups: ['Dock'], source: 'A' }, before: { groups: ['Quay'], source: 'B' } })], ['BA before', 'AB home']);
  same('first: extensions put first for this work, then his order of them', [says(two, 5, { first: ['B'], sources: ['A'] }), says(two, 5, { sources: ['B', 'A'] })], ['BA first', 'BA first']);
  const pub = table(L('A', all, { by: 'Dock' }), L('B', span(4, 6), { by: 'Official' }), L('C', span(4, 6), { by: 'Quay', marks: O.sourceMarks({ pkg: 'x.y.all.mangaplus' }) }));
  same('official: the publisher\'s own, then an official translation, at the first pick of a work', [says(pub, 5), says(pub, 5, { official: new Set(['A']) })].map((x) => x.split(' ')[0]), ['CBA', 'ACB']); same('… and never again once something of it was read', [says(pub, 5, { before: { groups: ['Rush'], source: 'X' } }), says(pub, 5, { home: { groups: ['Rush'], source: 'X' } })], ['ABC farthest', 'ABC farthest']);
  same('farthest: who goes on from here without a hole, not who has most of the work', says(table(L('A', [...span(1, 80), 90], { by: 'Dock' }), L('B', span(79, 99), { by: 'Quay' })), 80), 'BA farthest');
  same('… an upload without a group counts at every extension that has it, whichever list came first', (() => { const j = (first, second) => O.buildChapters({ lists: [L(first, all, { pages: 20 }), L(second, span(1, 5), { pages: 20 }), L('Q', span(4, 7), { by: 'Quay' })] }); return [says(j('A', 'B'), 5), says(j('B', 'A'), 5)].map((x) => x.replace(/^[AB]Q farthest$/, 'joined first')); })(), ['joined first', 'joined first']);
  same('version: the newest', says(table(L('A', all, { by: 'Dock' }), L('B', all, { by: 'Quay', post: ' v2' })), 5), 'BA version');
  same('quicker: not oddly short, the extension that answers best, the newest', [says(table(L('A', all, { by: 'Dock', pages: 5 }), L('B', all, { by: 'Quay', pages: 20 })), 5), says(two, 5, { trouble: (s) => (s === 'A' ? 1 : 0) }), says(two, 5, { speed: (s) => (s === 'A' ? 900 : 200) }), says(table(L('A', all, { by: 'Dock' }), L('B', all, { by: 'Quay', late: 1 })), 5)], ['BA quicker', 'BA quicker', 'BA quicker', 'BA quicker']);
  same('more pages are no reason: they may be adverts', says(table(L('A', all, { by: 'Dock', pages: 20 }), L('B', all, { by: 'Quay', pages: 24 })), 5), 'AB');
  same('left out is never taken, by its group or by who put it up, not even alone', [says(two, 5, { out: ['Dock'] }), says(table(L('A', all, { by: 'Uploaded by Ana' }), L('B', all, { by: 'Quay' })), 5, { out: ['Ana'] }), says(table(L('A', all, { by: 'Dock' })), 5, { out: ['Dock'] }), says(table(L('A', all, { by: 'Dock & Quay' })), 5, { out: ['Dock'] })], ['B', 'B', '', 'A']);

  /* ---- the places of one upload ---- */
  const joined = table(L('A', all, { by: 'Dock', pages: 20 }), L('B', all, { by: 'Dock', pages: 20 }), L('C', all, { by: 'Dock', pages: 20 })); const at = (taste) => { const r = O.pick(row(joined, 5), { languages: ['en'], ...taste }).releases[0]; return `${r.places.map((p) => p.sourceId).join('')} ${r.id.split('|')[0]}`; };
  same('one upload at three extensions: the one chosen, of home, of the chapter before, of his order; a sick one last; its id is where it is read', [at({}), at({ chosen: [{ source: 'C' }] }), at({ home: { groups: ['Dock'], source: 'B' }, before: { groups: [], source: 'C' } }), at({ before: { groups: [], source: 'C' } }), at({ sources: ['C', 'B'] }), at({ waiting: new Set(['A']) }), at({ trouble: (s) => (s === 'A' ? 3 : 0) })], ['ABC A', 'CAB C', 'BCA B', 'CAB C', 'CBA C', 'BCA B', 'BCA B']);

  const half = table(L('A', all, { by: 'Dock', pages: 20, pre: '🔒 ' }), L('B', all, { by: 'Dock', pages: 20 })); const from = (taste) => O.pick(row(half, 5), { languages: ['en'], ...taste }).releases[0].places.map((p) => p.sourceId).join('');
  same('the same upload free at one extension and locked at another: read where it is free, whatever his order says', [row(half, 5).releases.length, from({}), from({ sources: ['A', 'B'] }), from({ home: { groups: ['Dock'], source: 'A' } })], [1, 'BA', 'BA', 'BA']);

  /* ---- what is only read for want of the usual changes no habit ---- */
  const gap = table(L('A', [1, 2, 3, 5, 6], { by: 'Dock' }), L('B', all, { by: 'Quay' })); let home, before; const path5 = [];
  for (const n of span(1, 6)) { const c = O.pick(row(gap, n), { languages: ['en'], home, before, rows: gap.rows, ...(n === 1 ? { groups: ['Dock'] } : {}) }); const r = { lang: c.lang, groups: c.groups, source: src(c.releases[0]) }; before = r; home = O.homeAfter(home, r, { lately: gap.rows.slice(Math.max(0, n - 3), n) }); path5.push(r.source); }
  same('chapter 4 from another group, and 5 from his own again', path5.join(''), 'AAABAA');
  const d = { lang: 'en', groups: ['Dock'], source: 'A' }, q = { lang: 'en', groups: ['Quay'], source: 'B' }; same('home: set by the first, moved by hand; by itself only after three chapters it did not have', [O.homeAfter(undefined, q), O.homeAfter(d, q), O.homeAfter(d, q, { byHand: true }), O.homeAfter(d, q, { lately: gap.rows.slice(3, 6) }), O.homeAfter(d, q, { lately: gap.rows.slice(6, 9) })].map((x) => x.source).join(''), 'BABAB');

  /* ---- 200 made-up works: every door opens the same upload ---- */
  let seed = 20261223; const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const int = (a, b) => a + Math.floor(rnd() * (b - a + 1)), one = (xs) => xs[int(0, xs.length - 1)], maybe = (p) => rnd() < p; const shuffle = (xs) => xs.map((x) => [rnd(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  const GROUPS = ['Dock', 'Quay', 'Rush', 'Dock & Quay', 'Uploaded by Ana', 'No Group', 'MTL', 'Official', undefined, undefined, undefined]; const SRCS = ['A', 'B', 'C', 'D', 'E', 'F'];
  const state = () => {
    const last = int(6, 40); const some = shuffle(SRCS).slice(0, int(2, 6)); const lists = some.flatMap((s) => {
      const lang = one(['en', 'en', 'en', 'ar', 'ar', 'pt-BR', 'all']), from = maybe(0.7) ? 1 : int(1, last), to = maybe(0.6) ? last : int(from, last), holes = maybe(0.4) ? new Set(span(from, to).filter(() => maybe(0.2))) : new Set(); const at = span(from, to).filter((n) => !holes.has(n)); if (!at.length) return [];
      const base = one([18, 20, 24]); return [L(s, at, { lang, by: one(GROUPS), late: int(0, 9), ...(maybe(0.5) ? { pages: (n) => (maybe(0.03) ? 3 : base + (n % 5)) } : {}), ...(maybe(0.15) ? { pre: '🔒 ' } : {}), ...(maybe(0.1) ? { access: one(['locked', 'external']) } : {}), ...(maybe(0.1) ? { edition: 'colour' } : {}), ...(maybe(0.15) ? { post: ' v2' } : {}), ...(maybe(0.1) ? { marks: ['publisher'] } : {}) })];
    });
    const read = () => ({ lang: 'en', groups: maybe(0.5) ? [one(['Dock', 'Quay', 'Rush'])] : [], source: one(SRCS) }); const sick = new Map(SRCS.map((s) => [s, maybe(0.2) ? int(1, 3) : 0]));
    const taste = { languages: shuffle(['en', 'ar', 'pt']).slice(0, int(1, 3)), ...(maybe(0.4) ? { chosen: [maybe(0.5) ? { group: one(['Dock', 'Quay']) } : { source: one(SRCS) }] } : {}), ...(maybe(0.3) ? { groups: [one(['Dock', 'Rush'])] } : {}), ...(maybe(0.5) ? { home: read() } : {}), ...(maybe(0.3) ? { first: [one(SRCS)] } : {}), ...(maybe(0.4) ? { sources: shuffle(SRCS).slice(0, 3) } : {}), ...(maybe(0.2) ? { out: [one(['Dock', 'Rush', 'Ana'])] } : {}), ...(maybe(0.25) ? { waiting: new Set([one(SRCS)]) } : {}), ...(maybe(0.3) ? { trouble: (s) => sick.get(s) } : {}), ...(maybe(0.1) ? { edition: 'colour' } : {}) };
    return { lists, taste };
  };
  const WORK = { key: 'al:9001', ids: { al: 9001 }, titles: [{ text: 'Lantern Street', kind: 'main', from: 'al' }], authors: [], format: 'manga', synopses: [], adult: false, editions: [], sourceRefs: [] };
  const apart = [], orders = [], paid = [], wrong = []; let asked = 0, works = 0, foreign = 0;
  while (works < 200) {
    const { lists, taste } = state(); if (lists.length < 2) continue; const t = O.buildChapters({ lists }), mixed = O.buildChapters({ lists: shuffle(lists) }); works++; if (JSON.stringify(t) !== JSON.stringify(mixed)) orders.push(lists);
    const wholes = t.rows.filter(O.isWhole);
    for (const i of new Set([int(1, wholes.length - 1), int(1, wholes.length - 1), int(1, wholes.length - 1)])) {
      const r = wholes[i], prev = wholes[i - 1]; if (!r || !prev) continue; const before = { lang: 'en', groups: one([[], ['Dock'], ['Quay']]), source: one(SRCS) }; const T = { ...taste, before, rows: t.rows };
      const tap = O.orderReleases(r, T).list[0]?.id ?? null, go = O.pick(r, T)?.releases[0].id ?? null, down = O.planOf(WORK, t, [r], { prefs: T }).jobs[0]?.release.id ?? null;
      const lang = O.pick(r, T)?.lang; let on = null;
      if (lang) { const now = { key: prev.key, lang, groups: before.groups, edition: T.edition ?? 'main', sourceId: before.source }; const x = O.onward(t, now, T); if (x.kind === 'chapter' && x.row === r) { const best = x.ways[0].releases[0], p = O.placesInOrder(best, now, T)[0]; on = `${p.sourceId}|${p.url}`; } } else foreign++;
      asked++; if (!(tap === go && go === down && (on === go))) apart.push({ key: r.key, tap, go, down, on, T: { ...T, rows: undefined } });
      const open = O.orderReleases(r, T).list; if (open.some((x) => x.access !== 'open')) wrong.push(r.key); if (T.out && open.some((x) => (x.groups.length ? x.groups.every((g) => T.out.includes(g)) : T.out.includes(x.uploader)))) wrong.push(r.key); if (open.length > 1 && open[0].marks?.includes('paid') && open.some((x) => !x.marks?.includes('paid'))) paid.push(r.key);
    }
  }
  ok(`${works} works, ${asked} chapters (${foreign} in none of his languages): a tap, Continue, reading on and a download name one upload at one extension`, asked > 450 && foreign < asked / 3 && !apart.length, apart.slice(0, 3));
  ok('… the same table in another order of answers', !orders.length, orders[0]); ok('… nothing locked, elsewhere or left out is opened, and nothing to be paid for while something else opens', !wrong.length && !paid.length, [wrong, paid]);

  /* ---- how long the page is held up: told, not judged (the machine may be busy) ---- */
  const big = Array.from({ length: 40 }, (_, k) => ({ sourceId: `s${k}`, lang: k % 5 ? 'en' : 'ar', title: 'Foo', chapters: span(1, 500).reverse().map((n) => ({ name: k % 3 === 0 ? `Vol.${Math.ceil(n / 9)} Ch.${n} - Title of ${n}` : k % 3 === 1 ? `Chapter ${n}: The long night` : `الفصل ${n}`, url: `/${k}/${n}`, at: T0 + n * DAY + k * 3_600_000, ...(k % 4 ? { scanlator: `Group ${k % 7}` } : {}) })) }));
  let long = 0, pieces = 0, t0 = performance.now(); const all0 = t0; const t = await O.buildChaptersLater({ lists: big }, undefined, async () => { long = Math.max(long, performance.now() - t0); pieces++; await new Promise((r) => setTimeout(r, 0)); t0 = performance.now(); }); const built = performance.now() - all0;
  ok('40 lists of 500 chapters: 500 rows', t.rows.length === 500 && t.rows[0].releases.length > 5, t.rows.length); const p0 = performance.now(); for (const r of t.rows) O.pick(r, { languages: ['en'], rows: t.rows });
  console.log(`     in ${pieces + 1} pieces, the longest ${long.toFixed(1)} ms (16 wanted on a quiet machine), ${built.toFixed(0)} ms in all; the upload of each of 500 chapters chosen in ${(performance.now() - p0).toFixed(0)} ms`);

  console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
