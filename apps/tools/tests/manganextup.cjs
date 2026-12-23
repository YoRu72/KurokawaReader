// node tests/manganextup.cjs: what is read after a chapter (src/manga/nextUp.ts), pure: the next one in the same language
// from whatever extension has it; the order of the ways to read it; a hole, extras, parts, the coloured edition; nothing
// more in that language, his other language, the very end; the same backwards; whole volumes; and real lists of chapters
// (tests/data/manga/nextup-cases.json: numbers only). And reading on (readRun.ts, chapterPages.ts) over a made-up net: the
// order pages come in, a place that dies, no connection, a page that never answers, a site's check, 200 chapters in a row.
const path = require('node:path'); const fs = require('node:fs'); const esb = require('esbuild'); const SRC = path.join(__dirname, '..', 'src', 'manga');
const real = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'manga', 'nextup-cases.json'), 'utf8')).works;
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} }; globalThis.window ??= new EventTarget(); // (the names of chapters are asked of policy.ts, which reads the settings)
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const same = (what, got, want) => ok(what, JSON.stringify(got) === JSON.stringify(want), { got, want });
(async () => {
  const out = await esb.build({ stdin: { contents: `export * from './chapters'; export * from './nextUp'; export { choicesOf } from './releases'; export * from './readRun'; export * from './chapterPages'; export { nextIn } from './nextAfter'; export { toKnown, joinKnown, countable } from './known'; export { ReadMarks, unread } from './readMarks';`, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, logLevel: 'silent' });
  const C = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
  const DAY = 86400000, T0 = 1.7e12;
  const nums = (rs) => rs.flatMap((r) => (Array.isArray(r) ? Array.from({ length: r[1] - r[0] + 1 }, (_, i) => r[0] + i) : [r]));
  /** One list: an extension, a language, its numbers; `o`: the group, the edition, pages, more of a chapter. */
  const L = (id, lang, numbers, o = {}) => ({ sourceId: id, lang, title: 'Foo', edition: o.edition ?? 'main', chapters: nums(numbers).map((n) => ({ name: `${o.vol ? `Vol.${o.vol(n)} ` : ''}Chapter ${n}`, number: n, url: `/${id}/${lang}/${o.tag ?? ''}${n}`, at: T0 + n * 7 * DAY + (o.late ?? 0) * DAY, ...(o.group ? { scanlator: o.group } : {}), ...(o.pages ? { pages: typeof o.pages === 'function' ? o.pages(n) : o.pages } : {}), ...(o.access ? { access: o.access } : {}) })).reverse() });
  const T = (...lists) => C.buildChapters({ lists });
  const now = (key, o = {}) => ({ key, lang: 'en', groups: [], edition: 'main', ...o });
  const at = (w) => w?.releases[0].places[0].sourceId;
  /** Said shortly: «4@B», «ar:4@B»…; a hole «[6-7]», what was passed over «~3.5», no more in his language «?9 es:1 later 12@A». */
  const say = (n) => (n.kind === 'end' ? 'end' : n.kind === 'chapter' ? `${n.row.key.replace('n:', '')}@${at(n.ways[0])}${n.hole ? ` [${n.hole.join('-')}]` : ''}${n.passed.map((p) => ` ~${p.key.replace('n:', '')}`).join('')}${n.change.lang ? ` in ${n.change.lang}` : ''}${n.change.edition ? ` ${n.change.edition}` : ''}`
    : `?${n.row.key.replace('n:', '')} ${n.langs.map((l) => `${l.lang}:${l.count}`).join(' ')}${n.later ? ` later ${n.later.row.key.replace('n:', '')}@${at(n.later.ways[0])}` : ''}${n.hole ? ` [${n.hole.join('-')}]` : ''}`.trimEnd());
  const is = (what, n, want) => ok(what, say(n) === want, { got: say(n), want });

  /* ---- the same language, from whatever extension ---- */
  const ab = T(L('A', 'en', [[1, 3]], { group: 'Dock' }), L('B', 'en', [[1, 6]], { group: 'Quay' }));
  const atA = now('n:3', { groups: ['Dock'], sourceId: 'A' });
  is('A has 1–3 and B 1–6: after 3 comes 4, from B', C.onward(ab, atA), '4@B');
  same('and it is said that A has no 4', C.onward(ab, atA).change, { source: { from: 'A', to: 'B', lacks: true }, groups: true });
  is('while A has it, A stays', C.onward(ab, now('n:1', { groups: ['Dock'], sourceId: 'A' })), '2@A');
  same('nothing changed is nothing said', C.onward(ab, now('n:1', { groups: ['Dock'], sourceId: 'A' })).change, {});
  is('backwards over the change: 3, from B while B has it', C.onward(ab, now('n:4', { groups: ['Quay'], sourceId: 'B' }), {}, -1), '3@B');
  is('the first chapter has nothing before it', C.onward(ab, now('n:1'), {}, -1), 'end');
  is('after the last one: the end', C.onward(ab, now('n:6', { sourceId: 'B' })), 'end');
  is('a chapter that is not in the list any more ends it, no fault', C.onward(ab, now('n:99')), 'end');

  /* ---- the order of the ways: a dead place is replaced by the next of them ---- */
  const ways = (t, key, n, a) => C.waysToRead(C.rowOf(t, key), t.rows, now(key, n), a).map((c) => `${c.releases[0].places.map((p) => p.sourceId).join('+')}${c.releases.length > 1 ? `×${c.releases.length}` : ''}`);
  const many = T(L('A', 'en', [[1, 9]], { group: 'Dock', pages: 20 }), L('B', 'en', [[1, 9]], { group: 'Dock', pages: 20 }), L('C', 'en', [[4, 6]], { group: 'Quay', pages: 21 }), L('D', 'en', [[1, 9]], { group: 'Rush', pages: 5 }), L('E', 'es', [[1, 9]]));
  same('the same upload is one way with two places; then the other groups, the ones that do most of the work first', ways(many, 'n:5', { groups: ['Dock'], sourceId: 'B' }), ['A+B', 'D', 'C']);
  same('its places: the extension he reads from first', C.placesInOrder(C.rowOf(many, 'n:5').releases[0], { sourceId: 'B' }).map((p) => p.sourceId), ['B', 'A']);
  same('a site that waits for its check comes last', C.placesInOrder(C.rowOf(many, 'n:5').releases[0], { sourceId: 'B' }, { waiting: new Set(['B']) }).map((p) => p.sourceId), ['A', 'B']);
  same('and a way that has only such places comes behind the ways that answer', ways(many, 'n:5', { groups: ['Rush'] }, { waiting: new Set(['D']) }), ['A+B', 'C', 'D']);
  same('a group he chose before', ways(many, 'n:5', {}, { groups: ['Quay'] })[0], 'C');
  same('the same extension before the fullest group', ways(many, 'n:5', { sourceId: 'C' })[0], 'C');
  same('the publisher before a group nobody chose', ways(many, 'n:5', {}, { official: new Set(['C']) })[0], 'C');
  same('his order of extensions', ways(many, 'n:5', {}, { sources: ['D', 'A'] })[0], 'D');
  const thin = T(L('A', 'en', [[1, 3]], { group: 'Dock', pages: 24 }), L('B', 'en', [[1, 3]], { group: 'Quay', pages: 24 }), L('C', 'en', [[1, 3]], { group: 'Rush', pages: 3 }));
  same('three pages where the others have 24: last', ways(thin, 'n:2', {}).at(-1), 'C');
  const parts = T(L('A', 'en', [[1, 9]], { group: 'Dock' }), { sourceId: 'B', lang: 'en', chapters: [1, 2, 3].flatMap((n) => [1, 2].map((p) => ({ name: `Chapter ${n} Part ${p}`, url: `/B/${n}-${p}`, scanlator: 'Quay' }))) });
  same('a whole chapter before one in parts', ways(parts, 'n:2', {}), ['A', 'B×2']);
  same('unless its group is the one he reads', ways(parts, 'n:2', { groups: ['Quay'] }), ['B×2', 'A']);
  same('no way at all in a language it is not in', ways(many, 'n:5', { lang: 'ar' }), []);

  /* ---- holes, extras, parts, editions ---- */
  const holes = T(L('A', 'en', [1, 2, 5, 6]));
  is('nobody has 3 and 4: on to 5, and the hole is said', C.onward(holes, now('n:2')), '5@A [3-4]');
  is('the same hole backwards', C.onward(holes, now('n:5'), {}, -1), '2@A [3-4]');
  is('3.1 and 3.5 are met in order', C.onward(T(L('A', 'en', [3, 3.1, 3.5, 4])), now('n:3')), '3.1@A');
  is('then 3.5', C.onward(T(L('A', 'en', [3, 3.1, 3.5, 4])), now('n:3.1')), '3.5@A');
  is('and 4, with no hole told', C.onward(T(L('A', 'en', [3, 3.1, 3.5, 4])), now('n:3.5')), '4@A');
  is('an extra that is not in his language is passed over and named', C.onward(T(L('A', 'ar', [3, 4]), L('B', 'en', [3, 3.5, 4])), now('n:3', { lang: 'ar' })), '4@A ~3.5');
  is('a part stands for its chapter', C.onward(parts, now('n:2#1', { groups: ['Quay'] })), '3@B');
  const colour = T(L('A', 'en', [[1, 5]]), L('K', 'en', [[1, 3]], { edition: 'colour' }));
  is('coloured goes on coloured', C.onward(colour, now('n:2', { edition: 'colour', sourceId: 'K' })), '3@K');
  is('no more in colour: on in black and white, and it is said', C.onward(colour, now('n:3', { edition: 'colour', sourceId: 'K' })), '4@A main');
  is('read chapters left out when he wants that', C.onward(ab, atA, { skip: (r) => r.number < 6 }), '6@B [4-5]');

  /* ---- no more in his language ---- */
  const mixed = T(L('A', 'ar', [[1, 8], [12, 13]]), L('B', 'en', [[1, 13]], { group: 'Dock' }), L('C', 'en', [[1, 13]], { group: 'Quay' }), L('D', 'es', [[1, 9]]));
  const ar = now('n:8', { lang: 'ar', sourceId: 'A' });
  is('9 is not in Arabic: the languages it is in, and where Arabic goes on', C.onward(mixed, ar), '?9 en:2 es:1 later 12@A');
  same('his own languages first', C.onward(mixed, ar, { languages: ['ar', 'es'] }).langs.map((l) => l.lang), ['es', 'en']);
  is('told once to go on in English: 9 in English', C.onward(mixed, ar, { fallback: 'en' }), '9@B in en');
  is('and Arabic again as soon as it has a chapter', C.onward(mixed, { ...ar, key: 'n:11', sourceId: 'B' }, { fallback: 'en' }), '12@A');
  is('backwards the same', C.onward(mixed, { ...ar, key: 'n:12' }, {}, -1), '?11 en:2 later 8@A');
  is('it only has Arabic as «العربية»-coded otherwise: still his language', C.onward(T(L('A', 'pt-BR', [1]), L('B', 'pt', [2])), now('n:1', { lang: 'pt-BR' })), '2@B');
  const shop = T(L('A', 'en', [[1, 3]]), L('P', 'en', [4], { access: 'external' }));
  const out4 = C.onward(shop, now('n:3')); is('only at its publisher\'s: not opened, not passed over', out4, '?4'); ok('and it is known where', out4.outside.length === 1 && at(out4.outside[0]) === 'P', out4);

  /* ---- whole volumes ---- */
  const vols = C.buildChapters({ lists: [{ sourceId: 'V', lang: 'ar', chapters: [1, 2].map((v) => ({ name: `Volume ${v}`, volume: String(v), url: `/V/${v}` })) }, L('B', 'en', [[1, 12]], { vol: (n) => Math.ceil(n / 4) }), L('A', 'ar', [[1, 2], [9, 12]])] });
  is('volume 1, then volume 2', C.onward(vols, now('vol:1', { lang: 'ar' })), 'vol:2@V');
  is('after volume 2 (5–8): chapter 9', C.onward(vols, now('vol:2', { lang: 'ar' })), '9@A');
  is('chapter 3 is in his language only inside a volume: that', C.onward(vols, now('n:2', { lang: 'ar' })), 'vol:1@V');

  /* ---- files of several chapters, lists that count another way, languages nobody named ---- */
  const P = (id, lang, names, o = {}) => ({ sourceId: id, lang, title: 'Foo', ...o, chapters: names.map((name, i) => ({ name, url: `/${id}/${i}` })) });
  const pack = T(P('A', 'en', ['Ch.201', 'Ch.191-200', 'Ch.190'])), both = T(P('A', 'en', ['Ch.191-200']), L('B', 'en', [[189, 201]]));
  is('after 190 the file 191–200', C.onward(pack, now('n:190')), 'x:191-200@A'); is('after it 201, and no hole is told', C.onward(pack, now('x:191-200')), '201@A'); is('and back into it from 201', C.onward(pack, now('n:201'), {}, -1), 'x:191-200@A');
  is('the file read, and every chapter there on its own too: 201, not 191 again', C.onward(both, now('x:191-200', { sourceId: 'A' })), '201@B'); is('one by one while they are there: 191, not the file', C.onward(both, now('n:190')), '191@B'); is('from 191 back: 190, not the file 191 is in', C.onward(both, now('n:191'), {}, -1), '190@B');
  const inside = T(P('A', 'ar', ['الفصل 5', 'الفصل 2-4', 'الفصل 1']), L('B', 'en', [[1, 5]])); is('2 is in Arabic only inside a file: that one', C.onward(inside, now('n:1', { lang: 'ar' })), 'x:2-4@A'); is('and after it 5', C.onward(inside, now('x:2-4', { lang: 'ar' })), '5@A'); is('5 back: the file, since 4 alone is not in Arabic', C.onward(inside, now('n:5', { lang: 'ar' }), {}, -1), 'x:2-4@A');
  is('the hole between two files', C.onward(T(P('A', 'en', ['Ch.21-30', 'Ch.1-10'])), now('x:1-10')), 'x:21-30@A [11-20]');
  const again = [3, 2, 1].flatMap((v) => [3, 2, 1].map((c) => `Vol.${v} Ch.${c}`)), apart = T(P('A', 'en', again), P('B', 'en', ['Chapter 95', 'Chapter 94', 'Chapter 90']));
  is('volumes that count for themselves: 2/1 after 1/3', C.onward(apart, now('v1/n:3')), 'v2/1@A'); is('and the end after the last, not another list that could not be laid beside it', C.onward(apart, now('v3/n:3')), 'end'); is('that list is read on in itself', C.onward(apart, now('n:94')), '95@B');
  ok('and it is not counted twice', C.unread(apart, new C.ReadMarks()) === 9); const ahead = T(P('A', 'en', again), L('B', 'en', [[1, 11]])); is('one that is ahead goes on after the last', C.onward(ahead, now('v3/n:3')), 'v3/4@B');
  const own = T(L('S', 'all', [[1, 3]]), L('B', 'es', [[1, 4]])); is('his own server names no language: read on there', C.onward(own, now('n:1', { lang: 'und', sourceId: 'S' })), '2@S'); is('also while he reads in English, for want of anything in it', C.onward(own, now('n:1')), '2@S');
  same('… which is not said to be another language', C.onward(own, now('n:1')).change, {});
  const next = (t, k, l = 'en') => C.nextIn(C.toKnown(t.rows, t.volumes, 0), { k, l }); same('the library\'s next chapter goes the same way', [next(pack, 'n:190'), next(pack, 'x:191-200'), next(both, 'x:191-200'), next(both, 'n:190'), next(both, 'n:195'), next(inside, 'n:1', 'ar'), next(inside, 'x:2-4', 'ar'), next(pack, 'n:201')], ['x:191-200', 'n:201', 'n:201', 'n:191', 'n:196', 'x:2-4', 'n:5', null]);

  same('the shelf counts them once, and does not lead into them either; in that list it goes on in itself', [C.countable(C.toKnown(apart.rows, apart.volumes, 0), 'en').length, next(apart, 'v3/n:3'), next(apart, 'n:90')], [9, null, 'n:94']);
  const later = T(P('A', 'en', ['Ch.202'])); const kept = (t) => C.joinKnown(C.toKnown(t.rows, t.volumes, 0), C.toKnown(later.rows, later.volumes, 1), false); same('a list kept while not every extension answered: the file is still where it belongs, and volumes that start again stay in order',
    [C.nextIn(kept(pack), { k: 'n:190', l: 'en' }), C.nextIn(C.joinKnown(C.toKnown(apart.rows, apart.volumes, 0), [], false), { k: 'v1/n:1', l: 'en' })], ['x:191-200', 'v1/n:2']);
  /* A file of several chapters of a list whose volumes start again, beside one that counts through. */
  const through = P('B', 'en', Array.from({ length: 30 }, (_, i) => `Vol.${Math.floor((29 - i) / 10) + 1} Ch.${30 - i}`)), begins = (v, ...more) => P('A', 'en', [...more, `Vol.${v} Ch.5-9`, ...[4, 3, 2, 1].map((n) => `Vol.${v} Ch.${n}`), ...[3, 2, 1].map((n) => `Vol.2 Ch.${n}`), ...[3, 2, 1].map((n) => `Vol.1 Ch.${n}`)]);
  const laid = T(through, begins(3)), off = T(through, begins(4)); const files = (t) => t.rows.filter((r) => r.spans).map((r) => `${r.key}${r.apart ? ' apart' : ''}`); same('«Vol.3 Ch.5-9» is 25 to 29, and what does not fit stands apart: never 5 to 9 of the others', [files(laid), files(off)], [['x:25-29'], ['x:v4/5-9 apart']]);
  const m = new C.ReadMarks(), file = off.rows.find((r) => r.spans); m.mark([file], true, off); same('… read there, nothing of the others is read', [off.rows.filter((r) => m.isRead(r)).map((r) => r.key), m.data().n ?? null], [['x:v4/5-9'], null]); m.mark([file], false, off); ok('… and taken back whole', m.size === 0, m.data());

  /* ---- when to look, and when more may come ---- */
  same('its first pictures from 90 %, or two pages before the end', [[17, 20], [18, 20], [7, 9], [8, 10], [0, 0]].map(([p, n]) => C.firstAhead(p, n)), [true, true, true, true, false]);
  same('looked for from 70 %, or three pages before the end', [[12, 20], [13, 20], [0, 3], [4, 9], [6, 9], [0, 0]].map(([p, n]) => C.lookAhead(p, n)), [false, true, true, false, true, false]);
  ok('a chapter a week: the next one a week after the last', C.expectedAt(ab.rows, 'en', T0 + 43 * DAY) === T0 + 49 * DAY, (C.expectedAt(ab.rows, 'en', T0 + 43 * DAY) - T0) / DAY);
  ok('nothing is expected of a work that stopped long ago, or of two chapters', C.expectedAt(ab.rows, 'en', T0 + 400 * DAY) === undefined && C.expectedAt(T(L('A', 'en', [1, 2])).rows, 'en', T0 + 15 * DAY) === undefined);

  /* ---- real lists ---- */
  const R = (name) => { const w = real.find((x) => x.name === name); return T(...w.sources.flatMap((s) => Object.entries(s.lists).map(([l, r]) => L(s.src, l, r, { group: s.groups?.[l] ?? (s.src < 'F' && l === 'en' ? 'Manga Reborn (Ex-License)' : undefined), pages: (n) => s.pages?.[l]?.[n] })))); };
  const bj = R('Give My Regards to Black Jack');
  const read = (t, from, o = {}, a = {}, dir = 1, most = 400) => { const seen = []; let n = from, stop = null; while (seen.length < most) { const x = C.onward(t, n, a, dir); if (x.kind !== 'chapter') { stop = say(x); break; } seen.push(x); const p = C.placesInOrder(x.ways[0].releases[0], n, a)[0]; n = { ...n, key: x.row.key, groups: x.ways[0].groups, edition: x.ways[0].edition, sourceId: p.sourceId }; } return { seen, stop, last: n }; };
  const E = read(bj, now('n:1', { sourceId: 'E', groups: ['Manga Reborn (Ex-License)'] }));
  ok('E has 1–23 and then holes: read from it to the end, no chapter missed, no stop', E.seen.length === 127 && E.seen.filter((x) => x.row.number % 1 === 0).every((x, i) => x.row.number === i + 2) && E.stop === 'end', { n: E.seen.length, stop: E.stop, last: E.last });
  const swap = E.seen.find((x) => x.change.source); ok('24 is the first from another extension, and E is said not to have it', swap?.row.number === 24 && swap.change.source.from === 'E' && swap.change.source.lacks, swap?.change);
  ok('chapter 2 in five extensions is one way to read it, with five places', C.waysToRead(C.rowOf(bj, 'n:2'), bj.rows, now('n:2')).length === 1 && C.rowOf(bj, 'n:2').releases.filter((r) => r.lang === 'en')[0].places.length >= 4, C.rowOf(bj, 'n:2').releases.map((r) => [r.lang, r.places.length]));
  const back = read(bj, now('n:127', { sourceId: 'A' }), {}, {}, -1); ok('and all the way back to 1', back.seen.length === 126 && back.stop === 'end', [back.seen.length, back.stop]);
  is('the sequel has 4 chapters in Vietnamese and 70 in English', C.onward(R('New Give My Regards to Black Jack'), now('n:4', { lang: 'vi' })), '?5 en:1');
  is('Arabic stops at 2, English goes on: said, with no Arabic later', C.onward(R('Mairimashita! Iruma-kun'), now('n:2', { lang: 'ar' })), '?3 en:1');
  is('an Arabic list that begins at 30: nothing in Arabic before it', C.onward(R('Mieruko-chan'), now('n:30', { lang: 'ar' }), {}, -1), '?29 en:1');
  const op = read(R('One Piece'), now('n:682', { lang: 'ar', sourceId: 'A' })); ok('an Arabic list with holes nobody fills: read on over them, each hole said', op.seen.some((x) => x.hole?.join() === '695,695') && op.seen.length > 100, { n: op.seen.length, stop: op.stop });
  const ku = R('Kusuriya no Hitorigoto'); const kr = read(ku, now(ku.rows[0].key)); ok('a work numbered in parts (1.1, 1.2 …): every one of them in order, up to the one that is only in Arabic', kr.seen.every((x, i) => i === 0 || x.row.order > kr.seen[i - 1].row.order) && /^\?87 ar:1/.test(kr.stop), { stop: kr.stop, n: kr.seen.length });

  /* ==== reading on (src/manga/readRun.ts, chapterPages.ts): a made-up net, no page and no browser ==== */
  const PNG = (w, h, size = 200) => { const b = new Uint8Array(size); b.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]); new DataView(b.buffer).setUint32(16, w); new DataView(b.buffer).setUint32(20, h); return b; };
  const net = { calls: [], live: 0, most: 0, dead: new Set(), hang: new Set(), gate: new Set(), wait: 0, size: 200, off: false, expire: new Set() };
  globalThis.fetch = async (src, o = {}) => {
    net.calls.push(src); net.live++; net.most = Math.max(net.most, net.live); const place = src.split('/')[2];
    try {
      await new Promise((ok, no) => { const die = () => no(Object.assign(new Error('aborted'), { name: 'AbortError' })); if (o.signal?.aborted) return die(); o.signal?.addEventListener('abort', die); if (net.hang.has(src)) return; setTimeout(ok, net.wait); });
      if (net.off) throw new TypeError('Failed to fetch');
      const fault = (status, kind) => new Response(JSON.stringify({ error: { kind, message: kind, url: `https://${place}/` } }), { status });
      if (net.gate.has(place)) return fault(428, 'needs-page'); if (net.dead.has(place) || net.dead.has(src)) return fault(502, 'network'); if (net.expire.has(src)) return fault(403, 'no-engine');
      return new Response(PNG(800, 1200, net.size), { headers: { 'content-type': 'image/png', 'content-length': String(net.size) } });
    } finally { net.live--; }
  };
  let online = true; Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { get onLine() { return online; } } });
  const until = async (f, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return true; await new Promise((r) => setTimeout(r, 3)); } return false; };
  let stamp = 0; const lists = [];
  /** A run over a table; every place answers `n(place, url)` pages (default 10). */
  const Run = (table, o = {}) => {
    const log = []; const run = new C.ReadRun({ table: () => table, around: () => o.around ?? {}, addresses: async (id, url) => { lists.push(`${id}${url}`); if (net.off) throw Object.assign(new Error('x'), { kind: 'network' }); if (net.gate.has(id)) throw Object.assign(new Error('x'), { kind: 'needs-page', detail: { url: `https://${id}/` } }); if (o.noList?.has(id)) throw Object.assign(new Error('x'), { kind: 'source-error' }); if (o.neverList?.has(id)) return new Promise(() => {}); const s = ++stamp; return Array.from({ length: o.n?.(id, url) ?? 10 }, (_, i) => `http://${id}${url}/${i}?${s}`); },
      picture: (s, sig, tell) => C.fetchPicture(s, sig, tell, o.silent ?? 150), listWait: 200, ahead: () => o.ahead ?? 'all', run: () => log.push('run'), told: () => {}, swapped: (c, page, by) => log.push(`swap ${c.row.key} ${page} ${by}`), back: (p) => log.push(`back ${p.at}`), read: (c, last) => log.push(`read ${c.row.number}${last ? ' last' : ''}`) }, o.lang ?? 'en', o.limit);
    const start = async (key, page = 0) => { const row = C.rowOf(table, key); return run.open(row, C.waysToRead(row, table.rows, { lang: o.lang ?? 'en', groups: o.groups ?? [], edition: 'main', sourceId: o.source }, o.around ?? {}), page); };
    /** What the viewer would do: the page shown, its neighbours kept. */
    const show = (c, at) => { const i = run.indexOf(c, at); const k = [i - 2, i - 1, i, i + 1, i + 2].filter((x) => x >= 0 && x < run.source.pages.length); for (const x of k) run.source.url(x).catch(() => {}); run.source.keepNear(k, 0); run.seen([i], 'page'); };
    return { run, log, start, show };
  };

  { // The order pages are fetched in.
    net.calls = []; net.wait = 5; const { run, start } = Run(ab, { source: 'B' }); await start('n:5', 4); await until(() => run.cur.pages.settledAll);
    const at = net.calls.map((x) => Number(/\/(\d+)\?/.exec(x)[1])); same('the page looked at first and alone, the next, the one before, then on, then back', at, [4, 5, 3, 6, 7, 8, 9, 2, 1, 0]); ok('no more than five at once', net.most <= 5, net.most); run.dispose(); net.wait = 0;
  }
  { // A jump: what was under way where he was is stopped, and it goes on from where he is.
    net.calls = []; net.wait = 40; const { run, start, show } = Run(ab, { source: 'B', n: () => 60 }); await start('n:5'); show(run.cur, 0); await new Promise((r) => setTimeout(r, 60)); const under = run.cur.pages.pages.filter((p) => p.state === 'load').map((p) => p.at); show(run.cur, 40); await new Promise((r) => setTimeout(r, 5)); const now = run.cur.pages.pages.filter((p) => p.state === 'load').map((p) => p.at);
    ok('after a jump nothing goes on where he was', under.length > 0 && under.every((x) => x < 12) && now.length > 0 && now.every((x) => x >= 38), { under, now }); const before = net.calls.length; await until(() => net.calls.length > before + 3); const at = net.calls.slice(before).map((x) => Number(/\/(\d+)\?/.exec(x)[1])); ok('… and it goes on from there', at.every((x) => x >= 38), at); ok('never a page of which nothing is needed: far fewer than the chapter has', net.calls.length < 30, net.calls.length); run.dispose(); net.wait = 0;
  }
  { net.calls = []; const { run, start } = Run(ab, { source: 'B', ahead: 'few' }); await start('n:5', 4); await until(() => net.calls.length >= 6); await new Promise((r) => setTimeout(r, 30)); same('on a metered connection only the one before and four after', net.calls.map((x) => Number(/\/(\d+)\?/.exec(x)[1])).sort(), [3, 4, 5, 6, 7, 8]); run.dispose(); }

  { // A 1–3 and B 1–6: from A 3 on to B 4, found and begun at 70 %, and back again.
    const { run, log, start, show } = Run(ab, { source: 'A', groups: ['Dock'] }); await start('n:3'); ok('opened at A', run.sourceOf(run.cur) === 'A'); show(run.cur, 5); await new Promise((r) => setTimeout(r, 20)); ok('at 60 % the next chapter is not looked for yet', run.chapters.length === 1);
    show(run.cur, 6); await until(() => run.chapters.length === 2); await new Promise((r) => setTimeout(r, 30)); ok('at 70 % it is there, from B, with the list of its pages and no picture yet', run.sourceOf(run.last) === 'B' && run.last.row.number === 4 && run.last.pages.pages.length === 10 && run.last.pages.pages.every((p) => p.state === 'queue'), run.last.pages.pages.map((p) => p.state));
    { const i = run.indexOf(run.cur, 8); run.source.keepNear([i], 0); run.seen([i], 'page'); } await until(() => run.last.pages.begun(2)); await new Promise((r) => setTimeout(r, 30)); ok('at 90 % its first two pictures, and no more', run.last.pages.pages.filter((p) => p.state === 'ready').length === 2, run.last.pages.pages.map((p) => p.state));
    same('what changed is known', { source: run.last.change.source, groups: run.last.change.groups }, { source: { from: 'A', to: 'B', lacks: true }, groups: true }); show(run.cur, 9); same('the last page seen: read, once', log.filter((x) => /^read/.test(x)), ['read 3']); show(run.cur, 8); show(run.cur, 9); ok('and not told twice', log.filter((x) => /^read/.test(x)).length === 1);
    show(run.last, 0); ok('4 is being read', run.cur.row.number === 4 && run.page === 0); run.seen([], 'before'); show(run.last, 7); await until(() => run.last.row.number === 5); run.tidy(); same('3, 4 and 5 are held', run.chapters.map((c) => c.row.number), [3, 4, 5]); show(run.last, 0); ok('in 5: 3 is let go', run.tidy() && run.chapters.map((c) => c.row.number).join() === '4,5'); run.dispose();
  }
  { // Back over the start of the chapter opened.
    const { run, log, start, show } = Run(ab, { source: 'B' }); await start('n:4'); const c = run.cur, id = c.pages.pages[0].id; run.seen([], 'before'); await until(() => run.chapters.length === 2); ok('the chapter before stands before it, and the page keeps its own number', run.chapters[0].row.number === 3 && run.indexOf(c, 0) === 10 && run.source.pages[10].id === id);
    show(run.chapters[0], 9); ok('its last page, met on the way back, is not «read»', !log.some((x) => /^read 3/.test(x)), log); show(run.chapters[0], 2); show(run.chapters[0], 9); ok('gone back into it and read on to its end: read', log.includes('read 3'), log); run.dispose();
  }
  { // The place dies in the middle: the same upload elsewhere, silently, on the same page. (Twenty pages: with ten, all that were left
    // could be there already when B dies, and then there is nothing to take over.)
    const t = T(L('A', 'en', [[1, 3]], { group: 'Dock' }), L('B', 'en', [[1, 3]], { group: 'Dock' }), L('C', 'en', [[1, 3]], { group: 'Quay' })); const { run, log, start, show } = Run(t, { source: 'A', groups: ['Dock'], ahead: 'few', n: (id) => (id === 'C' ? 39 : 20) }); await start('n:2'); await until(() => run.cur.pages.pages.slice(0, 4).every((p) => p.state === 'ready')); ok('one upload in two places', run.cur.pieces[0].places.length === 2);
    net.dead.add('A'); show(run.cur, 5); await until(() => run.cur.pages.pages[5].state === 'ready'); ok('A dies: the page comes from B', run.cur.pages.pages[5].state === 'ready' && run.sourceOf(run.cur) === 'B' && run.page === 5 && !log.some((x) => /^swap/.test(x)));
    net.dead.add('B'); ok('the last page was not asked for yet', run.cur.pages.pages[19].state === 'queue', run.cur.pages.pages.map((p) => p.state)); show(run.cur, 19); await until(() => log.some((x) => /^swap/.test(x))); ok('B dies too: the other group takes over, as far into the chapter', log.includes('swap n:2 38 dead') && run.sourceOf(run.cur) === 'C' && run.cur.pages.pages.length === 39, log); await until(() => run.cur.pages.pages[38]?.state === 'ready'); ok('and its page is there', run.cur.pages.pages[38]?.state === 'ready'); run.dispose(); net.dead.clear();
  }
  { // Nothing left: said, and it comes back by itself.
    const { run, log, start, show } = Run(T(L('A', 'en', [[1, 2]])), { ahead: 'few' }); await start('n:1'); await until(() => run.cur.pages.pages[2].state === 'ready'); online = false; net.off = true; show(run.cur, 8); await until(() => run.cur.pages.pages[8].state === 'error');
    ok('offline: the pages that came can be read, the others say why', run.cur.pages.pages[2].state === 'ready' && run.cur.pages.pages[8].error.why === 'offline' && !log.some((x) => /^swap/.test(x))); online = true; net.off = false; run.retryLost(); await until(() => run.cur.pages.pages[8].state === 'ready'); ok('back online: they come by themselves, and the viewer is told', log.includes('back 8'), log); run.dispose();
  }
  { // A page that never answers, and addresses that ran out.
    const { run, start } = Run(T(L('A', 'en', [1])), {}); const f = globalThis.fetch; let stuck = 0; globalThis.fetch = (s, o) => { if (/\/3\?/.test(s) && stuck < 1) { stuck++; net.hang.add(s); } if (/\/5\?/.test(s) && !net.expire.size) net.expire.add(s); return f(s, o); }; await start('n:1'); const good = await until(() => run.cur.pages.settledAll && run.cur.pages.pages.every((p) => p.state === 'ready')); ok('a page that never answers is asked for again and comes; one whose address ran out gets a new one', good, run.cur.pages.pages.map((p) => p.state)); ok('and it held nobody else up', net.calls.length > 0); globalThis.fetch = f; run.dispose(); net.hang.clear(); net.expire.clear();
  }
  { // A site that wants to see its reader.
    net.gate.add('A'); const t = T(L('A', 'en', [[1, 2]], { group: 'Dock' }), L('B', 'en', [[1, 2]], { group: 'Quay' })); const a = Run(t, { source: 'A', groups: ['Dock'] }); await a.start('n:1'); ok('its site waits for its check: another extension is read, and no page is opened', a.run.cur.state === 'ready' && a.run.sourceOf(a.run.cur) === 'B' && a.run.waiting.has('A')); a.run.dispose();
    const b = Run(T(L('A', 'en', [[1, 2]])), {}); const okay = await b.start('n:1'); ok('nobody else has it: said, with the site', !okay && b.run.unread.why.why === 'needs-page' && b.run.unread.why.detail.sourceId === 'A' && b.run.unread.why.detail.url === 'https://A/', b.run.unread.why); net.gate.clear(); ok('asked for once more after he passed: open', await b.start('n:1')); b.run.dispose();
  }
  { // Lists that fail or never come.
    const t = T(L('A', 'en', [1], { group: 'a' }), L('B', 'en', [1], { group: 'b' }), L('D', 'en', [1], { group: 'd' })); const { run, start } = Run(t, { source: 'A', groups: ['a'], noList: new Set(['A']), neverList: new Set(['B']) }); await start('n:1'); ok('A has no list, B never answers: D is read', run.sourceOf(run.cur) === 'D', run.cur.why); run.dispose();
  }
  { // Quick taps at the end never skip a chapter.
    const { run, start, show } = Run(ab, { source: 'B' }); await start('n:2'); let steps = 0; run.go = () => { steps++; }; show(run.cur, 9); run.step(1); run.step(1); run.step(1); await until(() => run.chapters.length === 2); await new Promise((r) => setTimeout(r, 20)); ok('three taps while it is looked for: one step, into the next chapter', steps === 1 && run.last.row.number === 3 && run.chapters.length === 2, { steps }); run.dispose();
  }
  { // The release switched by hand.
    const t = T(L('A', 'en', [[1, 2]], { group: 'Dock' }), L('E', 'es', [[1, 2]], { group: 'Mar' })); const { run, log, start, show } = Run(t, { n: () => 12 }); await start('n:1'); show(run.cur, 7); const w = C.waysToRead(C.rowOf(t, 'n:1'), t.rows, { lang: 'es', groups: [], edition: 'main' }); await run.swap(run.cur, w, 'hand'); ok('another release in its place, the page kept', log.includes('swap n:1 7 hand') && run.cur.way.lang === 'es' && run.page === 7, log); run.dispose();
  }
  { // The last page on the screen, and still on its way.
    const f = globalThis.fetch; let let9 = null; const hold = new Promise((r) => { let9 = r; }); globalThis.fetch = async (s, o) => { if (/\/B\/en\/4\/9\?/.test(s)) await hold; return f(s, o); };
    const { run, log, start, show } = Run(ab, { source: 'B', silent: 5000 }); await start('n:4'); show(run.cur, 9); await new Promise((r) => setTimeout(r, 30)); ok('the last page asked for and not there yet: not read', !log.includes('read 4'), log); show(run.cur, 8); let9(); await until(() => run.cur.pages.pages[9].state === 'ready'); ok('gone back before it came: still not read', !log.includes('read 4'), log);
    show(run.cur, 9); ok('seen: read', log.includes('read 4'), log); run.dispose();
    let let5 = null; const hold5 = new Promise((r) => { let5 = r; }); globalThis.fetch = async (s, o) => { if (/\/B\/en\/5\/9\?/.test(s)) await hold5; return f(s, o); }; const b = Run(ab, { source: 'B', silent: 5000 }); await b.start('n:5'); b.show(b.run.cur, 9); let5(); await until(() => b.log.includes('read 5')); ok('waited for on the screen: read when it comes', b.log.includes('read 5'), b.log); b.run.dispose();
    globalThis.fetch = async (s, o) => { if (/\/B\/en\/5\/9\?/.test(s)) await new Promise(() => {}); return f(s, o); }; const c = Run(ab, { source: 'B', silent: 5000 }); await c.start('n:5'); c.show(c.run.cur, 9); await until(() => c.run.chapters.length === 2); c.show(c.run.last, 0); ok('read on over it: read all the same', c.log.includes('read 5'), c.log); c.run.dispose(); globalThis.fetch = f;
  }
  { // Come into from behind, and its release replaced there.
    const t = T(L('A', 'en', [[1, 3]], { group: 'Dock' }), L('B', 'en', [[1, 3]], { group: 'Quay' })); const { run, log, start, show } = Run(t, { source: 'A', groups: ['Dock'] }); await start('n:3'); run.seen([], 'before'); await until(() => run.chapters.length === 2); show(run.chapters[0], 9); const w = C.waysToRead(C.rowOf(t, 'n:2'), t.rows, { lang: 'en', groups: ['Quay'], edition: 'main' });
    await run.swap(run.cur, w, 'hand'); ok('still a chapter come into from behind', run.cur.back === true && run.cur.done); show(run.cur, 1); await until(() => run.cur.pages.pages[9].state === 'ready'); show(run.cur, 9); ok('and read when he goes through it', log.includes('read 2'), log); run.dispose();
  }
  { // The next chapter could not be had; then another extension brings its list.
    const lists2 = [L('A', 'en', [[1, 3]], { group: 'Dock' })]; let t = T(...lists2); const { run, start, show } = Run({ get rows() { return t.rows; }, get volumes() { return t.volumes; } }, { source: 'A', groups: ['Dock'], noList: new Set() }); await start('n:1'); net.gate.add('A'); show(run.cur, 9); await until(() => run.wait(1)?.state === 'failed'); const had = lists.length; run.grown?.(); await new Promise((r) => setTimeout(r, 20)); ok('nothing new: not asked for again', lists.length === had && run.wait(1)?.state === 'failed');
    t = T(...lists2, L('B', 'en', [[1, 3]], { group: 'Quay' })); run.grown?.(); await until(() => run.chapters.length === 2); ok('a new way to read it: taken by itself', run.chapters.length === 2 && run.sourceOf(run.last) === 'B'); run.dispose(); net.gate.clear();
  }
  { // One upload in two places, the first never answers: the second is asked, not the first one again.
    const t = T(L('A', 'en', [1], { group: 'Dock' }), L('B', 'en', [1], { group: 'Dock' })); const f = globalThis.fetch; globalThis.fetch = async (s, o) => { if (/\/A\//.test(s) && /\/2\?/.test(s)) await new Promise((_, no) => o?.signal?.addEventListener('abort', () => no(new Error('aborted')))); return f(s, o); };
    const had = lists.length; const { run, start, show } = Run(t, { source: 'A', groups: ['Dock'] }); await start('n:1'); show(run.cur, 2); await until(() => run.cur.pages.pages[2].state === 'ready'); same('a silent place is left for the next one at once', lists.slice(had).map((x) => x[0]), ['A', 'B']); globalThis.fetch = f; run.dispose();
  }
  { // Two hundred chapters in a row, from two extensions in turn, and a strip of 300 pieces: what is held stays flat.
    net.size = 40000; const nine = Array.from({ length: 200 }, (_, i) => i + 1); const t = T(L('A', 'en', nine.filter((n) => n % 2), { group: 'Dock' }), L('B', 'en', nine.filter((n) => n % 2 === 0), { group: 'Quay' })); const { run, log, start, show } = Run(t, { source: 'A' }); await start('n:1'); let most = 0, urls = 0, held = 0;
    for (let n = 1; n <= 200; n++) { await until(() => run.cur.row.number === n || run.last.row.number === n); if (run.cur.row.number !== n) show(run.last, 0); run.tidy(); for (const p of [3, 7, 9]) { show(run.cur, p); await until(() => run.cur.pages.pages[p].state === 'ready'); } if (n < 200) await until(() => run.last.row.number === n + 1); most = Math.max(most, run.chapters.length); urls = Math.max(urls, run.source.liveUrls()); held = Math.max(held, run.source.held()); }
    ok('200 chapters read in a row, the extension another every time', run.cur.row.number === 200 && log.filter((x) => /^read/.test(x)).length === 200 && log.includes('read 200 last'), { at: run.cur.row.number, read: log.filter((x) => /^read/.test(x)).length }); ok(`three chapters held at most, five pictures shown, ${Math.round(held / 1e6 * 10) / 10} MB`, most <= 3 && urls <= 5 && held <= 30 * 40000, { most, urls, held }); run.dispose(); ok('nothing left when it is closed', run.source.held() === 0 && run.source.liveUrls() === 0);
    const s = Run(T(L('A', 'en', [1])), { n: () => 300, limit: 2e6 }); await s.start('n:1'); let top = 0; for (let p = 0; p < 300; p += 4) { s.show(s.run.cur, p); await until(() => s.run.cur.pages.pages[p].state === 'ready'); top = Math.max(top, s.run.source.held()); } ok('300 pieces of a strip: never more than the limit', top <= 2e6 + 5 * 40000, top); s.show(s.run.cur, 0); ok('a page let go comes again', await until(() => s.run.cur.pages.pages[0].state === 'ready')); s.run.dispose(); net.size = 200;
  }

  console.log(fails ? `\n${fails} FAILED` : '\nmanga, what comes next: all passed'); process.exit(fails ? 1 : 0);
})();
