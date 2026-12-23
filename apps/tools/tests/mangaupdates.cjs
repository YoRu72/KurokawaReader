// The Manga library's update check, in node with a made-up engine:
//   · upcoming.ts: Mihon's own cases for release schedules (interval, weekdays, days of the month, batches, breaks, the
//     reader's own interval), the calendar, days across a clock change;
//   · updates.ts: which works are asked for and why others are not, which sources, one request at a time to each site,
//     limits, sites that want to see the reader, failures, stopping, going on after the app closed; what is news and
//     what is not; wishes; the Updates page, its badge and the notification, with 18+ on and off;
//   · follow.ts: new works by people followed.
process.env.TZ = 'America/New_York';
const F = require('./helpers/mangaShelfFake.cjs'); const { ok, entry, work, chapters, T0 } = F;
const DAY = 864e5, HOUR = 36e5;

async function upcoming() {
  const { upcoming: U } = await F.load(['upcoming']);
  const day = (s) => { const [y, m, d] = s.split('-').map(Number); return U.dayAt(y, m - 1, d); }; const say = (d) => { const x = U.ymd(d); return `${x.y}-${String(x.m + 1).padStart(2, '0')}-${String(x.d).padStart(2, '0')}`; };
  const noon = (d) => U.dayStart(d) + 12 * HOUR;
  const on = (days, per = 1) => days.flatMap((d) => Array.from({ length: per }, () => ({ at: noon(d), seen: noon(d) })));
  const every = (n, from, to) => { const out = []; for (let d = day(from); d <= day(to); d += n) out.push(d); return out; }; const weekly = (a, b) => every(7, a, b);
  const list = (...s) => s.map(day);
  const next = (today, chs, o = {}) => say(U.dayOf(U.expectNext(chs, { now: U.dayStart(day(today)) + 10 * HOUR, ...o, ...(o.expected ? { expected: U.dayStart(day(o.expected)) } : {}) }).next));
  const every0 = (chs) => U.scheduleOf(chs, U.dayOf(Date.now())).every;
  const t0 = noon(day('2020-01-01')) - 12 * HOUR; const at = (h) => ({ at: t0 + h * HOUR, seen: t0 + h * HOUR }); const seq = (n, f) => Array.from({ length: n }, (_, i) => at(f(i + 1)));
  const noDate = (xs) => xs.map(({ seen }) => ({ seen }));

  ok('interval: 7 days when there are too few different days, dated or not', every0(seq(50, () => 24)) === 7 && every0(noDate(seq(50, () => 24))) === 7);
  ok('interval: from the newer chapters', every0([...seq(5, (i) => i * 7 * 24), ...seq(10, (i) => 35 * 24 + i * 24)]) === 1);
  ok('interval: few chapters → only the last few count', every0([...seq(3, (i) => i * 7 * 24), ...seq(3, (i) => (21 + 365 + i * 7) * 24)]) === 7);
  ok('interval: many in one or two days → 7', every0(seq(10, () => 10)) === 7 && every0([...seq(2, () => 24), ...seq(5, () => 48)]) === 7);
  ok('interval: 1 day, under a day, 2 days, 25 h → 1, 43 h → 2', every0(seq(20, (i) => i * 24)) === 1 && every0(seq(20, (i) => i * 15)) === 1 && every0(seq(20, (i) => i * 48)) === 2 && every0(seq(5, (i) => i * 25)) === 1 && every0(noDate(seq(5, (i) => i * 25))) === 1 && every0(seq(20, (i) => i * 43)) === 2);
  const monThu = every(1, '2019-12-02', '2020-01-20').filter((d) => [0, 3].includes(U.weekday(d)));
  ok('weekdays: Mondays and Thursdays', JSON.stringify(U.scheduleOf(on(monThu), day('2020-01-21')).pattern) === '{"kind":"weekdays","days":[0,3]}' && next('2020-01-21', on(monThu)) === '2020-01-23');
  ok('month: a day, the last day, two days, a weekday, the last such weekday', next('2020-01-20', on(list('2019-09-15', '2019-10-15', '2019-11-14', '2019-12-15', '2020-01-16'), 2)) === '2020-02-15'
    && next('2020-02-05', on(list('2019-09-30', '2019-10-31', '2019-11-30', '2019-12-31', '2020-01-31'), 2)) === '2020-02-29'
    && next('2020-01-20', on(list('2019-10-01', '2019-10-15', '2019-11-01', '2019-11-16', '2019-12-01', '2019-12-15', '2020-01-01', '2020-01-15'), 2)) === '2020-02-01'
    && next('2020-01-10', on(list('2019-09-07', '2019-10-05', '2019-11-02', '2019-12-07', '2020-01-04'), 2)) === '2020-02-01'
    && next('2020-02-03', on(list('2019-09-27', '2019-10-25', '2019-11-29', '2019-12-27', '2020-01-31'), 2)) === '2020-02-28');
  const batch = every(21, '2019-09-02', '2019-12-16').flatMap((d) => [d, d + 1, d + 2]);
  ok('batches: three days every three weeks', next('2019-12-17', on(batch.filter((d) => d <= day('2019-12-17'))), { found: true }) === '2019-12-18' && next('2019-12-18', on(batch), { found: true }) === '2020-01-06');
  const seasons = on([...weekly('2019-01-02', '2019-03-27'), ...weekly('2019-07-03', '2019-09-25')]);
  ok('a break: asked again about when an earlier one ended', next('2019-12-20', seasons) === '2019-12-25' && next('2019-12-26', seasons) === '2020-01-01');
  ok('never more than 28 days between two checks', next('2020-01-31', on(list('2019-09-30', '2019-10-31', '2019-11-30', '2019-12-31', '2020-01-31'), 2), { found: true }) === '2020-02-28');
  const w = on(weekly('2019-12-04', '2019-12-25'));
  ok('due: asked on the day, and kept while nothing came', next('2020-01-01', w) === '2020-01-01' && next('2020-01-02', w, { expected: '2020-01-01' }) === '2020-01-01');
  const long = weekly('2019-10-02', '2019-12-25');
  ok('found: on the day, the day before, shortly before, late, an extra one', next('2020-01-01', on(weekly('2019-12-04', '2020-01-01')), { expected: '2020-01-01' }) === '2020-01-08'
    && next('2020-01-01', on([...long, day('2019-12-31')]), { expected: '2020-01-01', found: true }) === '2020-01-08'
    && next('2019-12-30', on([...long, day('2019-12-30')]), { expected: '2020-01-01', found: true }) === '2020-01-08'
    && next('2020-01-03', on([...weekly('2019-12-04', '2019-12-25'), day('2020-01-03')]), { expected: '2020-01-01', found: true }) === '2020-01-08'
    && next('2020-01-02', on([...long, day('2020-01-01'), day('2020-01-02')]), { expected: '2020-01-08', found: true }) === '2020-01-08');
  const old = weekly('2019-09-11', '2019-10-02');
  ok('after a break the schedule is followed again; during one the checks spread out', next('2020-01-01', on([...old, day('2020-01-01')]), { expected: '2020-01-22', found: true }) === '2020-01-08' && next('2020-01-01', on(old)) === '2020-01-22');
  ok('a schedule that moved is followed', next('2019-12-29', on([...every(5, '2019-10-01', '2019-12-15'), ...every(5, '2019-12-19', '2019-12-29')]), { expected: '2019-12-30', found: true }) === '2020-01-03');
  const gaps = [6, 5, 8, 6, 5, 6, 8, 6, 5].reduce((a, g) => [...a, a[a.length - 1] + g], [day('2019-10-18')]);
  ok('late as recent ones were: still asked for', next('2019-12-20', on(gaps), { expected: '2019-12-18' }) === '2019-12-20');
  ok('the reader\'s own interval is counted from what was found', next('2019-12-31', [], { own: 7, expected: '2020-01-01', found: true }) === '2020-01-07');
  ok('chapters dated in the future are not believed', next('2020-01-01', on([...weekly('2019-12-04', '2019-12-25'), day('2020-06-01')])) === '2020-01-01');
  { const weekly = (last) => Array.from({ length: 10 }, (_, i) => ({ at: noon(day(last) - i * 7), seen: noon(day(last) - i * 7) })); ok('a chapter of last week found today, the app having been closed: today\'s is still due; found on its own day: the next is in a week', next('2026-12-23', weekly('2026-12-16'), { found: true }) === '2026-12-23' && next('2026-12-23', weekly('2026-12-23'), { found: true }) === '2026-12-30' && next('2026-12-23', weekly('2026-12-22'), { found: true }) === '2026-12-29', [next('2026-12-23', weekly('2026-12-16'), { found: true })]); }
  ok('a day is a day across a clock change', say(U.dayOf(Date.UTC(2026, 2, 8, 4, 59))) === '2026-03-07' && say(U.dayOf(Date.UTC(2026, 2, 8, 5, 1))) === '2026-03-08' && U.dayStart(day('2026-03-09')) - U.dayStart(day('2026-03-08')) === 23 * HOUR && U.dayOf(U.dayStart(day('2026-11-01'))) === day('2026-11-01'));

  const now = U.dayStart(day('2026-12-23')) + 15 * HOUR; const d = (n) => U.dayStart(day('2026-12-23') + n);
  const rows = [
    { key: 'a', categories: ['c1'], next: d(0), top: 12.5 }, { key: 'b', categories: [], next: d(3), top: 7 }, { key: 'c', categories: ['c2'], next: d(3) },
    { key: 'over', over: true, categories: [], next: d(1) }, { key: 'past', categories: [], next: d(-1) }, { key: 'break', categories: [], next: d(2), paused: true }, { key: 'none', categories: [] },
  ];
  const c = U.coming(rows, { now });
  ok('calendar: by day, from today on; the finished, the past and those on a break are not in it', JSON.stringify(c.days.map((x) => [say(x.day), x.items.map((i) => i.row.key + (i.chapter ? `:${i.chapter}` : ''))])) === '[["2026-12-23",["a:13"]],["2026-12-26",["b:8","c"]]]' && c.count.get(day('2026-12-26')) === 2 && c.paused.map((x) => x.key).join() === 'break', c);
  ok('calendar: categories in and out, «no category» among them', U.coming(rows, { now, cats: { in: ['c1', ''], out: [] } }).days.flatMap((x) => x.items.map((i) => i.row.key)).join() === 'a,b' && U.coming(rows, { now, cats: { in: [], out: [''] } }).days.flatMap((x) => x.items.map((i) => i.row.key)).join() === 'a,c');
}


const LANGS = ['en', 'ar'];
async function updates() {
  const M = await F.load(['updates', 'engine', 'keep', 'known', 'follow', 'upcoming', 'library/profiles']); const { updates: U, keep: K, known: N, follow: W } = M;
  const P = (o = {}) => ({ every: 12, wifi: false, unmetered: false, charging: false, cats: { in: [], out: [] }, unread: false, finished: true, unstarted: false, early: true, facts: false, notify: true, ...o });
  const refs = (...ids) => ids.map((s) => ({ sourceId: s, url: `/m/${s}`, edition: 'main', linkedBy: 'id' })); let clock = T0;
  const fresh = (entries, o = {}) => { K.useBacking(K.inMemory()); const E = F.engine(M, o); const L = F.library(M, entries); clock = T0; const deps = { engine: E, library: L, sources: E.sources, langs: (e) => (e?.lang ? [e.lang] : LANGS), prefs: () => P(o.prefs), now: () => clock, saveEvery: 0, ...o.deps }; return { E, L, deps, U: new U.Updates(deps), found: [] }; };

  // ---- due
  const cond = { online: true, wifi: true, metered: false, charging: false }; ok('due: by the clock, and only on what the reader allows', U.due(P({ every: 0 }), 0, T0, cond) === 'off' && U.due(P(), T0 - 11 * HOUR, T0, cond).at === T0 + HOUR && U.due(P(), T0 - 12 * HOUR, T0, cond) === 'now' && U.due(P(), undefined, T0, { online: false }) === 'offline' && U.due(P({ wifi: true }), 0, T0, { online: true, wifi: false }) === 'wifi' && U.due(P({ unmetered: true }), 0, T0, { online: true, metered: true }) === 'metered' && U.due(P({ charging: true }), 0, T0, cond) === 'charging' && U.due(P(), T0 + 9e9, T0, cond) === 'now');

  // ---- which works
  const c = (id, o = {}, info = {}, e = {}) => { const x = entry(id, o, e); return { key: x.workKey, work: x.work, entry: x, info: { checkedAt: T0 - DAY, total: 10, unread: 0, ...info }, wishes: [] }; }; const src = new Map((await F.engine(M).sources()).map((s) => [s.id, s]));
  const all = [c(1), c(2, { format: 'oneshot' }), c(3, { status: 'finished', chapters: 100 }, { top: 100 }), c(4, { status: 'finished', chapters: 100 }, { top: 60 }), c(5, { status: 'finished' }, { newestAt: T0 - 200 * DAY }), c(6, {}, { unread: 3 }), c(7, {}, {}, { readKeys: ['n:1'] }), c(8, {}, { next: T0 + 5 * DAY }), c(9, {}, { next: T0 + DAY }), c(10, { sourceRefs: [] }), c(11, { adult: true }), c(12, {}, {}, { category: ['later'] }), { ...c(13, {}, { next: T0 + 9 * DAY }), wishes: [{ at: 1 }] }, c(14, { format: 'oneshot' }, { checkedAt: undefined, total: undefined })];
  const plan = (p, o = {}) => { const x = U.planUpdate(all, P(p), { sources: src, now: T0, langs: () => ['en'], ...o }); return [x.go.map((g) => g.c.key.slice(3)).join(), x.skipped.map((s) => `${s.key.slice(3)}:${s.why}`).join()]; };
  ok('which works: a one-shot once, a translation that is finished, one not expected yet are left out, with the reason; a finished series still being translated is asked for', JSON.stringify(plan({ cats: { in: [], out: ['later'] } })) === '["13,14,1,4,6,7,9","2:once,3:finished,5:finished,8:early,10:nowhere"]', plan({ cats: { in: [], out: ['later'] } }));
  ok('which works: chapters left to read, not begun', plan({ unread: true })[1].includes('6:unread') && plan({ unstarted: true })[1].includes('1:unstarted') && !plan({ unstarted: true })[1].includes('7:unstarted'));
  ok('which works: categories in; asked by name whatever the rules say', plan({ cats: { in: ['later'], out: [] } })[0] === '13,12' && plan({}, { only: new Set(['al:2', 'al:8']) })[0] === '2,8');
  ok('18+ off: not asked for, not counted, not named', !JSON.stringify(plan({})).includes('11')); globalThis.__adult = true; ok('18+ on: asked for again', plan({})[0].split(',').includes('11')); globalThis.__adult = false;
  const pick = (from, o = {}, e) => U.pickSources({ work: work(1, { sourceRefs: refs('s1', 's2', 's3', 's4', 'gone') }), info: { from }, entry: e }, ['en'], { sources: src, now: T0, ...o }).map((r) => r.sourceId).join();
  ok('which sources: in the language it is read in, the furthest along, the one read from; switched off, resting and unknown ones not', pick({ s1: { n: 5, top: 5, at: 1 }, s2: { n: 9, top: 9, at: 1 }, s4: { n: 9, top: 2, at: 1 } }) === 's2,s1,s4' && pick({}, { off: ['s2'], order: ['s4'] }) === 's4,s1' && pick({}, { rests: { s1: T0 + 1 } }) === 's2,s4' && pick({ s2: { n: 9, top: 9, at: 1 } }, {}, { last: { releaseId: 's4|/x' } }).startsWith('s4') && U.pickSources({ work: work(1, { sourceRefs: refs('s3') }), info: {} }, ['en'], { sources: src, now: T0 }).length === 1, pick({ s1: { n: 5, top: 5, at: 1 }, s2: { n: 9, top: 9, at: 1 }, s4: { n: 9, top: 2, at: 1 } }));

  // ---- a check, and what is news
  { const got = []; const X = fresh([entry(1, { sourceRefs: refs('s1', 's2') }, { lang: undefined }), entry(2, { sourceRefs: [{ sourceId: 's1', url: '/two', edition: 'main', linkedBy: 'id' }] })], { deps: { onFound: (f) => got.push(f) } }); const { E, L } = X;
    E.lists['s1|/m/s1'] = chapters(1, 10); E.lists['s2|/m/s2'] = chapters(1, 8, { group: 'Group B' }); E.lists['s1|/two'] = chapters(1, 3);
    const s1 = await X.U.start(); const i1 = await N.infoOf('al:1'); ok('the first look only learns what is there: nothing is news', s1.done === 2 && s1.chapters === 0 && got.length === 0 && (await U.updatesLog()).length === 0 && i1.total === 10 && i1.unread === 10 && i1.top === 10 && i1.from.s2.top === 8 && i1.every === 7 && !!i1.next && !!s1.ended, [s1, i1]);
    clock += 8 * DAY; L.change([{ key: 'al:1', read: ['n:1', 'n:2', 'n:11'] }]); await N.setNote('al:1', 'kept'); await N.editInfo('al:1', { groupsOut: ['Bad Group'] });
    E.lists['s1|/m/s1'] = [...chapters(1, 12), ...chapters(13, 13, { group: 'Bad Group' }), ...chapters(12, 12, { group: 'Other' }).map((x) => ({ ...x, url: '/c/12b' }))]; E.lists['s2|/m/s2'] = [...chapters(1, 8, { group: 'Group B' }), ...chapters(9, 14, { group: 'Group B' })];
    const s2 = await X.U.start(); const log = await U.updatesLog(); const i2 = await N.infoOf('al:1');
    ok('news: each new chapter once, whichever sources have it; not one already read, nor one only a group left out has', got.length === 1 && got[0].rows.map((r) => r.n).join() === '12,13,14' && log.length === 3 && s2.chapters === 3 && s2.works === 1 && log.find((r) => r.n === 13).g[0] === 'Group B' && log.find((r) => r.n === 13).s === 's2', [got.map((g) => g.rows), log]);
    ok('counts follow, and what the reader wrote stays', i2.total === 14 && i2.unread === 11 && i2.note === 'kept' && i2.foundAt === clock && i2.next > clock, i2);
    clock += 8 * DAY; const s3 = await X.U.start(); ok('nothing new: nothing said', s3.chapters === 0 && (await U.updatesLog()).length === 3);
    // a language that comes later, and a source just linked
    const e = L.get('al:1'); L.change([{ key: 'al:1', work: { ...e.work, sourceRefs: refs('s1', 's2', 's3') } }]); E.lists['s3|/m/s3'] = chapters(1, 20, { lang: 'ar' }); clock += 8 * DAY; got.length = 0; await X.U.start(); ok('a source just linked: only what goes further is news', got.length === 1 && got[0].rows.map((r) => r.n).join() === '15,16,17,18,19,20' && got[0].rows.every((r) => r.l === 'ar'), got.map((g) => g.rows.map((r) => r.n)));
    E.lists['s1|/m/s1'] = chapters(1, 15); clock += 40 * DAY; got.length = 0; await X.U.start(); ok('a chapter there in his second language is news again once it is out in the first', got.length === 1 && got[0].rows.map((r) => `${r.n}${r.l}`).join() === '15en' && (await U.updatesLog()).filter((r) => r.n === 15 && r.w === 'al:1').length === 1, got.map((g) => g.rows));
    L.change([{ key: 'al:2', lang: 'ar' }]); E.lists['s1|/two'] = chapters(1, 9); clock += 40 * DAY; got.length = 0; await X.U.start(); ok('a work read in Arabic: English chapters are no news', !got.some((g) => g.key === 'al:2'));
  }

  // ---- each site one at a time; limits; failures
  { const many = Array.from({ length: 60 }, (_, i) => entry(i + 1, { sourceRefs: [{ sourceId: ['s1', 's2', 's4'][i % 3], url: `/w${i}`, edition: 'main', linkedBy: 'id' }] })); const X = fresh(many); X.E.wait = 2; for (let i = 0; i < 60; i++) X.E.lists[`${['s1', 's2', 's4'][i % 3]}|/w${i}`] = chapters(1, 3); let told = 0; X.U.on(() => told++);
    const s = await X.U.start(); ok('one request at a time to a site, several sites side by side, everything told along the way', s.done === 60 && X.E.together === 1 && X.E.most === 3 && told >= 60 && s.troubles.length === 0, [s.done, X.E.together, X.E.most, told]); }
  { const X = fresh([1, 2, 3].map((i) => entry(i, { sourceRefs: [{ sourceId: 's1', url: `/w${i}`, edition: 'main', linkedBy: 'id' }] })), { deps: { now: () => Date.now() } }); for (let i = 1; i <= 3; i++) X.E.lists[`s1|/w${i}`] = (n) => { if (i === 1 && n === 1) throw X.E.error('limited', { retryAfter: 0.05 }); return chapters(1, 3); }; const t = Date.now(); const s = await X.U.start(); ok('over its limit: asked again after as long as the site says', s.done === 3 && s.troubles.length === 0 && Date.now() - t >= 45 && X.E.asked.slice(0, 2).join() === 's1|/w1,s1|/w1', X.E.asked); }
  { const X = fresh([1, 2, 3].map((i) => entry(i, { sourceRefs: [{ sourceId: 's1', url: `/w${i}`, edition: 'main', linkedBy: 'id' }, { sourceId: 's2', url: `/w${i}`, edition: 'main', linkedBy: 'id' }] }))); for (let i = 1; i <= 3; i++) { X.E.lists[`s1|/w${i}`] = () => { throw X.E.error('limited', { retryAfter: 86400 }); }; X.E.lists[`s2|/w${i}`] = chapters(1, i); } const s = await X.U.start();
    ok('a limit of a day: left alone, the other sources answer', X.E.asked.filter((x) => x.startsWith('s1')).length === 1 && s.troubles.length === 1 && s.troubles[0].why === 'limited' && s.troubles[0].works.length === 3 && (await N.infoOf('al:3')).total === 3 && s.rests.s1 > clock, s); }
  { const X = fresh(Array.from({ length: 6 }, (_, i) => entry(i + 1, { sourceRefs: [{ sourceId: 's1', url: `/w${i}`, edition: 'main', linkedBy: 'id' }, { sourceId: 's2', url: `/w${i}`, edition: 'main', linkedBy: 'id' }] }))); let pass = false; for (let i = 0; i < 6; i++) { X.E.lists[`s1|/w${i}`] = () => { if (!pass) throw X.E.error('needs-page', { url: 'https://site/look', ua: 'x' }); return chapters(1, 2); }; X.E.lists[`s2|/w${i}`] = () => { throw X.E.error('source-error'); }; }
    const s = await X.U.start(); const t = Object.fromEntries(s.troubles.map((x) => [x.sourceId, x]));
    ok('a site that wants to see the reader is asked once and waits; one that failed three times is left alone', X.E.asked.filter((x) => x.startsWith('s1')).length === 1 && X.E.asked.filter((x) => x.startsWith('s2')).length === 3 && t.s1.why === 'needs-page' && t.s1.url === 'https://site/look' && t.s1.works.length === 6 && t.s2.works.length === 6 && s.done === 6 && !!s.ended, [X.E.asked, s.troubles]);
    ok('a work nobody answered for keeps what was known, and is asked for again', !(await N.infoOf('al:1')).checkedAt && (await N.infoOf('al:1')).from.s1.fails === 1);
    X.E.asked.length = 0; const auto = await X.U.start({ by: 'auto' }); ok('by itself: sources left alone are not asked within the day, and it says so', X.E.asked.length === 0 && auto.skipped.every((x) => x.why === 'resting') && auto.skipped.length === 6);
    await X.U.start(); pass = true; X.E.asked.length = 0; const again = await X.U.retry('s1'); const last = await X.U.last(); ok('after its page was passed: those works again, and the list of troubles is mended', again.total === 6 && (await N.infoOf('al:6')).total === 2 && !last.troubles.some((x) => x.sourceId === 's1') && !last.rests.s1 && last.troubles.some((x) => x.sourceId === 's2'), last); }
  { const X = fresh([entry(1), entry(2)], { deps: { timeout: 20 } }); X.E.lists['s1|/m/1'] = () => new Promise(() => undefined); X.E.lists['s1|/m/2'] = chapters(1, 2); const s = await X.U.start(); ok('a source that never answers holds nothing up', s.done === 2 && s.troubles[0].why === 'timeout'); }
  { let on = true; const X = fresh([1, 2, 3, 4].map((i) => entry(i)), { deps: { online: () => on } }); for (let i = 1; i <= 4; i++) X.E.lists[`s1|/m/${i}`] = () => { if (i === 2 && on) { on = false; } if (!on) throw X.E.error('network'); return chapters(1, 2); }; const s = await X.U.start(); ok('no connection: it stops there, and nothing is held against the source', s.stopped === 'offline' && s.done === 1 && s.left.length === 3 && s.troubles.length === 0, s); on = true; for (let i = 1; i <= 4; i++) X.E.lists[`s1|/m/${i}`] = chapters(1, 2); const r = await X.U.resume(); ok('and goes on where it was', r.done === 4 && r.total === 4 && !!r.ended && X.E.asked.filter((x) => x === 's1|/m/1').length === 1, r); }
  { const X = fresh([1, 2, 3, 4, 5].map((i) => entry(i))); X.E.wait = 5; for (let i = 1; i <= 5; i++) X.E.lists[`s1|/m/${i}`] = chapters(1, 2); X.U.on((s) => { if (s.done === 2) X.U.stop(); }); const one = X.U.start(); const same = await X.U.start(); await one; ok('asked twice, one check runs; stopped by hand it can go on', same === X.U.state && same.stopped === 'user' && same.left.length === 3 && X.U.canResume(), same);
    const later = new U.Updates(X.deps); await K.keep().change('run', (s) => ({ ...s, stopped: undefined })); const was = await later.last(); ok('the app closed in the middle: it says so, and goes on', was.stopped === 'closed' && later.canResume() && (await later.resume()).done === 5 && (await new U.Updates(X.deps).last()).ended > 0, was); }
  { const X = fresh([entry(1)], {}); X.E.lists['s1|/m/1'] = () => { throw X.E.error('no-engine'); }; const s = await X.U.start(); ok('no engine: it stops, the works stay to be asked for', s.stopped === 'no-engine' && s.left.length === 1); }
  { const X = fresh([entry(1), entry(2)]); X.E.lists['s1|/m/1'] = chapters(1, 2); X.E.lists['s1|/m/2'] = () => { X.L.change([{ key: 'al:2', gone: true }]); return chapters(1, 2); }; const s = await X.U.start(); ok('a work taken out while it is asked for leaves nothing behind', s.done === 2 && (await K.keep().get('info:al:2')) === undefined && !!(await K.keep().get('info:al:1'))); }
  { const X = fresh([entry(1, { sourceRefs: refs('s1', 's2') }, { readKeys: ['n:2'] })]); X.E.lists['s1|/m/s1'] = chapters(1, 5); X.E.lists['s2|/m/s2'] = chapters(1, 5, { group: 'B' }); await X.U.start(); X.E.lists['s1|/m/s1'] = chapters(3, 5); X.E.lists['s2|/m/s2'] = () => { throw X.E.error('gone'); }; clock += 9 * DAY; await X.U.start(); const half = (await N.knownOf('al:1')).length; X.E.lists['s2|/m/s2'] = chapters(3, 5, { group: 'B' }); clock += 30 * DAY; await X.U.start({ only: ['al:1'] }); ok('chapters no source has any more go once all could be asked; one read stays', half === 5 && (await N.knownOf('al:1')).map((x) => x.k).join() === 'n:2,n:3,n:4,n:5', [half, await N.knownOf('al:1')]); }

  // ---- wishes
  { const got = []; const X = fresh([entry(1, {}, { lang: 'ar' })], { deps: { onFound: (f) => got.push(f) } }); X.E.lists['s1|/m/1'] = chapters(1, 5); const w9 = work(9, { sourceRefs: refs('s3') }), w8 = work(8, { sourceRefs: refs('s4'), adult: true }); X.E.lists['s3|/m/s3'] = []; X.E.lists['s4|/m/s4'] = chapters(1, 2);
    await U.wishFor(w9, { lang: 'ar' }); await U.wishFor(w8, {}); await U.wishFor(X.L.get('al:1').work, { lang: 'ar', from: 6 }); await U.wishFor(X.L.get('al:1').work, { lang: 'ar', from: 6 }); await X.U.start(); ok('«tell me when it is out»: nothing yet, once in the list, also of a work not in the library; 18+ is not asked for', got.length === 0 && (await U.watched()).get('al:1').wishes.length === 1 && X.E.asked.includes('s3|/m/s3') && !X.E.asked.includes('s4|/m/s4'), X.E.asked);
    X.E.lists['s3|/m/s3'] = chapters(1, 2); X.E.lists['s1|/m/1'] = [...chapters(1, 7), ...chapters(1, 7, { lang: 'ar' })]; clock += DAY; await X.U.start(); const f9 = got.find((g) => g.key === 'al:9'), f1 = got.find((g) => g.key === 'al:1'); const days = U.updateDays({ log: await U.updatesLog(), entries: X.L.all(), infos: new Map() });
    ok('it is out: told once, the wish is gone, the Updates page has it', f9.told.length === 1 && f9.rows[0].k === 'n:1' && f1.told.length === 1 && f1.rows.some((r) => r.n === 6 && r.l === 'ar') && !(await U.watched()).has('al:9') && !(await U.watched()).has('al:1') && days[0].works.map((x) => x.key).sort().join() === 'al:1,al:9' && (await K.keep().get('info:al:9')) === undefined, [got, days]);
    const ns = U.notices(got); ok('the notification: works with their numbers, the wished one marked', ns.find((x) => x.key === 'al:9').told && ns.length === 2 && ns.find((x) => x.key === 'al:9').numbers.join() === '1'); }

  // ---- the page, the badge, the notification
  { const D = T0; const log = [{ w: 'al:1', k: 'n:3', n: 3, l: 'en', s: 's1', u: '/3', g: ['A'], f: D }, { w: 'al:1', k: 'n:4', n: 4, l: 'en', s: 's1', u: '/4', g: ['Bad'], f: D }, { w: 'al:2', k: 'n:1', n: 1, l: 'en', s: 's1', u: '/1', f: D - DAY }, { w: 'al:3', k: 'n:1', n: 1, l: 'en', s: 's1', u: '/1', f: D }, { w: 'al:9', k: 'n:1', n: 1, l: 'en', s: 's1', u: '/1', f: D }, { w: 'al:1', k: 'n:2', n: 2, l: 'en', s: 's1', u: '/2', f: D - DAY }];
    const es = [entry(1, {}, { readKeys: ['n:2'] }), entry(2), entry(3, { adult: true })]; const o = { log, entries: es, infos: new Map([['al:1', { groupsOut: ['Bad'], marks: ['n:3'] }]]), seenAt: D - HOUR, downloaded: (w, k) => w === 'al:2' }; const say = (x) => JSON.stringify(U.updateDays({ ...o, ...x }).map((d) => d.works.map((w) => `${w.key.slice(3)}/${w.items.map((i) => i.row.n).join('+')}`)));
    ok('the page: by day and work; groups left out, works not in the library and 18+ are not there', say({}) === '[["1/3"],["2/1","1/2"]]', say({})); ok('the page: unread, downloaded, started, bookmarked, each with three states', say({ filter: { unread: 1 } }) === '[["1/3"],["2/1"]]' && say({ filter: { downloaded: 1 } }) === '[["2/1"]]' && say({ filter: { started: -1 } }) === '[["2/1"]]' && say({ filter: { bookmarked: 1 } }) === '[["1/3"]]');
    { const kept = es.map((e) => (e.workKey === 'al:1' ? { ...e, category: ['c1'] } : e)), by = (x) => say({ entries: kept, ...x }); ok('the page by category, and with the groups left out if asked', by({ cats: { in: [], out: ['c1'] } }) === '[["2/1"]]' && by({ cats: { in: ['c1'], out: [] } }) === '[["1/3"],["1/2"]]' && by({ cats: { in: [''], out: [] } }) === '[["2/1"]]' && by({ groupsOut: true }) === '[["1/4+3"],["2/1","1/2"]]' && U.freshCount({ ...o, entries: kept, cats: { in: [], out: ['c1'] } }) === 0, by({ groupsOut: true })); }
    ok('the badge counts what was found since, unread, and never what may not be shown', U.freshCount(o) === 1); globalThis.__adult = true; ok('18+ on: it is on the page and counted', U.freshCount(o) === 2 && say({}).includes('3/1')); globalThis.__adult = false;
    const f = (id, ns, x = {}) => ({ key: `al:${id}`, work: work(id, x), told: [], rows: ns.map((n) => ({ n: n ?? undefined })) }); const nt = U.notices([f(1, [7, 2.5, 1, 3, 4, 5, 6]), f(2, [null, null]), f(3, [1], { adult: true })]); ok('the notification: five numbers in order and how many more; none where there are no numbers; nothing of 18+', nt.length === 2 && nt[0].numbers.join() === '1,2.5,3,4,5' && nt[0].more === 2 && nt[1].numbers.length === 0 && nt[1].chapters === 2 && nt[1].more === 0 && nt[0].rows.length === 7); }

  // ---- people followed
  { K.useBacking(K.inMemory()); let list = [work(1), work(2)], down = false; const p = { key: 'al:p1', names: ['Oda'] }; let t = T0; const run = () => W.checkPeople({ worksOf: async () => { if (down) throw new Error('x'); return list; }, now: () => t }); await W.follow(p); const a = await run(); list = [work(1, { key: 'mb:7', ids: { al: 1, mb: 7 } }), work(2), work(3), work(4, { adult: true })]; const b = await run(); t += DAY; down = true; const c0 = await run(); down = false; const d = await run(); t += DAY; const e = await run();
    ok('people followed: the first look only learns; then each new work once, a day apart, a better key is no new work, 18+ is not told', a.length === 0 && b.length === 0 && c0.length === 0 && d.map((x) => x.work.key).join() === 'al:3' && e.length === 0, [a, b, c0, d, e]);
    const n = await W.newWorks(); globalThis.__adult = true; const n18 = await W.newWorks(); globalThis.__adult = false; ok('people followed: in Updates by day, 18+ only while it is on', n.length === 1 && n[0].items.length === 1 && n[0].items[0].by.join() === 'Oda' && n18[0].items.length === 2); await W.unfollow('al:p1'); ok('no longer followed', (await W.followed()).length === 0);
    await W.follow(p, [work(1)]); list = [work(1), work(5)]; t += DAY; ok('followed from the person\'s page: what is on it is known', (await run()).map((x) => x.work.key).join() === 'al:5'); }

  // ---- a big library, two profiles
  { const big = Array.from({ length: 3000 }, (_, i) => entry(i + 1, { sourceRefs: [{ sourceId: ['s1', 's2', 's4'][i % 3], url: `/w${i}`, edition: 'main', linkedBy: 'id' }] })); const X = fresh(big, { deps: { saveEvery: 1000 } }); X.E.chapters = () => new Promise((r) => setTimeout(() => r(chapters(1, 20)), 0)); let longest = 0, at = performance.now(); const beat = setInterval(() => { const n = performance.now(); longest = Math.max(longest, n - at); at = n; }, 1); const t = performance.now(); const s = await X.U.start(); clearInterval(beat); console.log(`     3,000 works checked in ${((performance.now() - t) / 1000).toFixed(1)} s, longest hold-up ${longest.toFixed(0)} ms`); ok('3,000 works are checked without holding anything up', s.done === 3000 && s.left.length === 0 && longest > 0 && longest < 1500, longest);
    const p2 = M.profiles.addProfile('B'); M.profiles.setActive(p2.id); ok('another profile has its own check, log and people', (await U.updatesLog()).length === 0 && (await new U.Updates(X.deps).last()) === null && (await W.followed()).length === 0 && U.updatePrefs.get().every === 12); M.profiles.setActive('p1'); }
}

(async () => { await upcoming(); await updates(); F.done(); })().catch((e) => { console.error(e); process.exit(1); });
