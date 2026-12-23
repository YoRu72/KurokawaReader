// What the manga pages that go by days are drawn from, in node:
//   · one row for a work read under two names in two extensions; a one-shot and its series, two numbers of one catalogue
//     and what the reader split stay two;
//   · by day, the last read first; search in every name, author, chapter number and extension;
//   · a chapter or a work taken away in every record it stands for, and given back as it was;
//   · works for adults: no row, no name of their extension while the switch is off;
//   · the next chapter: from what the library knows, else from the extension; «none yet» is not «not known»;
//   · 2,300 works read on 610 days, 19,000 chapters, without a pause; updates with what is left to read first.
const F = require('./helpers/mangaShelfFake.cjs'); const { ok, work, entry, T0 } = F; const DAY = 864e5;

async function main() {
  const M = await F.load(['historyRows', 'history', 'nextAfter', 'sourceNames', 'updateRows', 'updates', 'keep', 'known', 'engine']); const { historyRows: R, history: H, nextAfter: N, sourceNames: S, updateRows: U, updates: G, keep: K } = M; const adult = (on) => { globalThis.__adult = on; };
  let k = K.inMemory(); const fresh = () => { K.useBacking(K.inMemory()); k = K.keep(); }; fresh();
  const read = (w, n, at, o = {}) => H.noteReading(w, { key: `n:${n}`, number: n, lang: 'en', releaseId: `${o.s ?? 's1'}|/c/${n}`, page: o.page ?? 19, pages: 20, seconds: 120, ...(o.page === undefined ? { done: true } : {}), ...o.x }, { now: at });
  const lines = async (o) => R.historyLines(R.joinRecords(await H.allHistory()), o), flat = (d) => d.flatMap((x) => x.rows);
  const name = (text, lang) => ({ text, kind: 'main', from: 'al', ...(lang ? { lang } : {}) });

  // ---- two names, two extensions
  const vin = work(30642, { titles: [name('Vinland Saga', 'en'), name('ヴィンランド・サガ', 'ja'), name('فينلاند ساغا', 'ar')], authors: ['Yukimura Makoto'], sourceRefs: [{ sourceId: 's1', url: '/vinland', edition: 'main', linkedBy: 'id' }] });
  const bare = { ...work(0), key: 'src:s3|/v', ids: {}, titles: [name('فينلاند ساغا', 'ar'), name('Vinland Saga', 'en')], authors: ['Yukimura Makoto'], sourceRefs: [{ sourceId: 's3', url: '/v', edition: 'main', linkedBy: 'self' }] };
  await read(vin, 87, T0 - 2 * DAY); await read(bare, 88, T0 - 3600e3, { s: 's3', page: 13, x: { lang: 'ar' } }); await read(work(2, { title: 'Berserk', authors: ['Miura Kentarou'] }), 364, T0 - DAY);
  let d = await lines(); let rows = flat(d); const v = rows.find((x) => x.key === 'al:30642');
  ok('a work read under two names in two extensions is one row, under the number of its catalogue', rows.length === 2 && v?.keys.length === 2 && v.n === 2, rows.map((x) => [x.key, x.keys, x.n])); ok('the row is where he stopped last, in the extension read last', v?.last.k === 'n:88' && v.last.p === 13 && v.last.r.startsWith('s3|') && d[0].rows[0] === v, v?.last);
  ok('by day, the last read first', d.length === 2 && d[0].day - d[1].day === 1 && rows[1].title === 'Berserk', d.map((x) => [x.day, x.rows.length]));

  // ---- search
  const hit = async (q) => flat(await lines({ q, source: (id) => ({ s1: 'Paper Harbor', s3: 'مرسى' })[id] ?? '' })).map((x) => x.key).join(); const got = await Promise.all(['vin', 'ساغا', 'ヴィンランド', 'miura', '88', 'مرسي', 'vinland 88', 'nothing'].map(hit));
  ok('found by any name, author, chapter number and extension; every word must fit', got.join(' ') === 'al:30642 al:30642 al:30642 al:2 al:30642 al:30642 al:30642 ', got); ok('the name it was found by is said when it is not the one shown', flat(await lines({ q: 'ساغا', title: { lang: 'en' } }))[0].by === 'فينلاند ساغا' && !flat(await lines({ q: 'vinland', title: { lang: 'en' } }))[0].by);

  // ---- taken away, and back
  const sum = async () => JSON.stringify([...await H.allHistory()].sort()); const was = await sum(); let undo = await R.forgetLast(v); rows = flat(await lines()); ok('its last chapter taken away: the one before is the row', rows.find((x) => x.work.ids.al === 30642)?.last.k === 'n:87', rows.map((x) => x.last.k)); await undo(); ok('and given back as it was', await sum() === was);
  undo = await R.forgetRow(v); ok('the work taken away with both of its records', (await H.allHistory()).size === 1); await undo(); ok('and given back as it was', await sum() === was); undo = await H.clearHistory(); ok('everything cleared', !(await H.allHistory()).size); await undo(); ok('and given back as it was', await sum() === was);

  // ---- what stays two
  fresh(); const one = work(50, { title: 'Chain', format: 'oneshot', authors: ['F. T.'] }), series = work(51, { title: 'Chain', authors: ['F. T.'] }); await read(one, 1, T0 - 100); await read(series, 4, T0 - 200); ok('a one-shot and the series of the same name are two', flat(await lines()).length === 2);
  const a = work(60, { title: 'Harbor', authors: ['A B'] }), b = { ...work(0, { title: 'Harbor', authors: ['A B'] }), key: 'src:s2|/h', ids: {}, sourceRefs: [{ sourceId: 's2', url: '/h', edition: 'main', linkedBy: 'self' }] }; await read(a, 1, T0 - 300); await read(b, 2, T0 - 400, { s: 's2' });
  ok('the same name beside the same author is one work', flat(await lines()).length === 3); ok('what the reader split stays split', flat(R.historyLines(R.joinRecords(await H.allHistory(), { hand: { same: [], apart: [['al:60', 'src:s2|/h']] } }))).length === 4);

  // ---- works for adults
  const x18 = { ...work(70, { title: 'Hidden' }), adult: true }; adult(true); await read(x18, 1, T0); ok('18+ on: it is there', flat(await lines()).some((x) => x.title === 'Hidden')); adult(false); ok('18+ off: no row, and nothing found by its name', !flat(await lines()).some((x) => x.title === 'Hidden') && !flat(await lines({ q: 'hidden' })).length);
  const E = F.engine(M, { sources: [['s1', 'en'], ['s9', 'en', { warning: 'adult' }]] }); adult(true); await S.learnSources(['s1', 's9'], E); const on = !!S.sourceName('s9'); adult(false); ok('and its extension has no name either', on && S.sourceName('s1|/x')?.name && !S.sourceName('s9|/x'), [S.sourceName('s1'), S.sourceName('s9')]);

  // ---- the next chapter
  const w = work(80, { sourceRefs: [{ sourceId: 's1', url: '/w', edition: 'main', linkedBy: 'id' }] }), last = (n, o = {}) => ({ k: `n:${n}`, n, l: 'en', r: `s1|/c/${n}`, p: 19, of: 20, at: T0, s: 1, d: 1, ...o }); const X = { keys: ['al:80'], work: w };
  E.lists['s1|/w'] = F.chapters(1, 12, { lang: 'en' }); ok('asked of the extension when the library knows none', await N.chapterAfter({ ...X, last: last(11) }, { engine: E }) === 'n:12'); ok('the last one: none yet', await N.chapterAfter({ ...X, last: last(12) }, { engine: E }) === null);
  await k.set('known:al:80', [{ k: 'n:1', n: 1, l: ['en'], f: 1 }, { k: 'x:omake', x: 1, l: ['en'], f: 1 }, { k: 'n:2', n: 2, l: ['ar'], f: 1 }, { k: 'n:3', n: 3, l: ['en'], f: 1 }]); const asked = E.asked.length; ok('from what the library knows, in the language read, extras passed over', await N.chapterAfter({ ...X, last: last(1) }, { engine: E }) === 'n:3' && E.asked.length === asked);
  delete E.lists['s1|/w']; ok('no answer and nothing known: it is said that it is not known', await N.chapterAfter({ ...X, last: last(40) }, { engine: E }) === undefined); ok('no answer, but known to be the last', await N.chapterAfter({ ...X, last: last(3) }, { engine: E }) === null);

  // ---- a part of a chapter
  ok('a part goes by its own number', [{ k: 'n:81#2', n: 81 }, { k: 'v1/n:3#1', n: 3 }, { k: 'n:81', n: 81 }, { k: 'n:5.5', n: 5.5 }, { k: 'x:omake' }].map(R.numberOf).join() === '81.2,3.1,81,5.5,');
  await k.set('known:al:80', [{ k: 'n:81', n: 81, p: ['n:81#1', 'n:81#2'], l: ['en'], f: 1 }, { k: 'n:82', n: 82, l: ['en'], f: 1 }]); const from81 = (k1) => N.chapterAfter({ ...X, last: last(81, { k: k1 }) }, { engine: E });
  ok('after one part comes the next, after the last the next chapter', await from81('n:81#1') === 'n:81#2' && await from81('n:81#2') === 'n:82' && await from81('n:81') === 'n:82');
  { const m = new Map([['al:81', { w: work(81, { title: 'Cut' }), c: [{ ...last(81), k: 'n:81#2' }], d: [] }]]); const j2 = R.joinRecords(m); ok('and it is found by that number', flat(R.historyLines(j2, { q: 'cut 81.2' })).length === 1 && !flat(R.historyLines(j2, { q: 'cut 81.3' })).length); }

  // ---- as long as a history gets
  const big = new Map(); let n = 0; for (let i = 0; i < 2300; i++) { const c = [], at = T0 - Math.floor((i / 2300) * 610) * DAY - (i % 9) * 36e5, many = 1 + (i * 7) % 16; for (let j = 0; j < many; j++, n++) c.push({ k: `n:${j}`, n: j, l: 'en', r: `s${i % 5}|/c/${i}/${j}`, p: 19, of: 20, at: at - j * 6e4, s: 60, d: 1 }); big.set(`al:${9000 + i}`, { w: work(9000 + i, { titles: [name(`Work number ${i}`), name(`العمل ${i}`, 'ar'), name(`作品${i}`, 'ja')], authors: [`Author ${i % 400}`] }), c, d: [] }); }
  let t = performance.now(); const j = R.joinRecords(big), tj = performance.now() - t; t = performance.now(); const l1 = R.historyLines(j), t1 = performance.now() - t; t = performance.now(); R.historyLines(j, { q: 'number 77' }); const t2 = performance.now() - t; t = performance.now(); const l3 = R.historyLines(j, { q: 'العمل 1200' }), t3 = performance.now() - t;
  console.log(`     2,300 works, ${n} chapters: joined ${tj.toFixed(0)} ms, lines ${t1.toFixed(0)} ms, first search ${t2.toFixed(0)} ms, search ${t3.toFixed(0)} ms`); ok('2,300 works on 610 days in one go', l1.length >= 609 && flat(l1).length === 2300 && flat(l3).length === 1 && tj < 2500 && t1 < 800 && t2 < 1500 && t3 < 800, [l1.length, tj, t1, t2, t3]);

  // ---- updates
  const log = [['al:1', 9, 0], ['al:1', 10, 0], ['al:2', 4, 0], ['al:3', 1.5, 1]].map(([key, c, day], i) => ({ w: key, k: `n:${c}`, n: c, l: 'en', s: 's1', u: `/c/${c}`, f: T0 - day * DAY - i * 1000 })); const days = U.updateRows(G.updateDays({ log, entries: [entry(1, {}, { readKeys: ['n:9', 'n:10'] }), entry(2), entry(3)], infos: new Map(), seenAt: T0 - 5000 }));
  ok('updates: what is left to read first, what was read last', days[0].rows.map((x) => x.work.key).join() === 'al:2,al:1' && days[0].rows[0].fresh && days.length === 2, days.map((x) => x.rows.map((y) => [y.work.key, y.unread.length]))); ok('runs of numbers', JSON.stringify(U.runs([3, 1, 2, 7, 8.5, 9])) === '[[1,3],[7,7],[8.5,8.5],[9,9]]', U.runs([3, 1, 2, 7, 8.5, 9]));
  const c = U.chapterOf(log[0]); ok('a found chapter can be downloaded from where it was found', c.releases[0].id === 's1|/c/9' && c.releases[0].places[0].url === '/c/9');
  await U.saveUpdatesView({ filter: { unread: 1 } }); await U.saveUpdatesView({ seenAt: 7 }); ok('the page keeps its filter and when it was looked at', ((v) => v.filter.unread === 1 && v.seenAt === 7 && !v.catsOut.length && !v.groupsOut)(await U.updatesView()), await U.updatesView());
  F.done();
}
main().catch((e) => { console.error(e); process.exit(1); });
