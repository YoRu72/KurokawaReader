// A show's page opened again, in plain node (tests/helpers/alnode.cjs: the app's AniList layer, a made-up clock, a
// made-up AniList — never the real one, whose list would be written):
//   the page and its further facts are one request, and the facts are kept with it; a page only fetched ahead leaves
//   them out;
//   opened an hour later with AniList slow, busy or away: the kept copy at once, AniList's answer after it, its failure
//   said beside the copy;
//   the list entry changed on a kept copy never takes progress back: the copy says 5, AniList 9, the user marks 6 —
//   AniList must not end at 6, sent now or kept and sent later;
//   an answer asked for before a save never brings the old entry back, on the page or in the kept copy;
//   the merge itself, case by case;
//   the kept lists: a store that refuses to open once costs nothing, and is read a little later; another account's
//   lists are let go at once;
//   what a page fetches ahead waits while the page is put aside (anime/idleWarm.ts).
// node tests/alkept.cjs
const path = require('node:path'); const { world } = require('./helpers/alnode.cjs');
let fails = 0; const ok = (what, cond, x) => { if (!cond) fails++; console.log((cond ? 'ok   ' : 'FAIL ') + what + (cond || x === undefined ? '' : '   ' + JSON.stringify(x).slice(0, 500))); };
const HOUR = 3600e3; const entry = (progress, more = {}) => ({ id: 71, status: 'CURRENT', progress, score: 0, startedAt: { year: 2026, month: 12, day: 1 }, completedAt: null, ...more });
/** The page as views/animeEntry.ts asks for it: what it painted, and when. */
const open = (w, id, net = {}) => { const o = { painted: [] }; const t0 = w.now(); const put = (v) => o.painted.push({ at: w.now() - t0, kept: v.kept !== undefined, progress: v.entry?.progress, v });
  o.p = w.al.media(id, { whole: true, part: put, onKept: () => { o.said = 'kept'; }, ...net }).then((v) => { put(v); return v; }, (e) => { o.err = e; }); return o; };
const settle = async (w, p) => { let r; let e; p.then((v) => { r = v; }, (x) => { e = x; }); await w.wait(p); return { r, e }; };
const asked = (w) => w.log.filter((x) => x.q && !x.mutation);

(async () => {
  // ------------------------------------------------ one request for the page and its parts
  {
    const w = await world(); const a = open(w, 1); await w.wait(a.p); const d = await settle(w, w.detail.detailOf(1, 'Show 1', false));
    ok('the page, its characters, scores, recommendations and related works: one request', asked(w).length === 1 && w.log[0].cost === 1 && /characters\(/.test(w.log[0].q) && !!d.r, w.log.map((x) => [x.cost, x.q?.slice(0, 60)]));
    ok('its related works bring those related to them', /relations \{ edges \{[^]*relations \{ edges \{/.test(w.log[0].q));
    const b = open(w, 2); const d2 = settle(w, w.detail.detailOf(2, 'Show 2', false)); await w.wait(b.p); ok('the parts asked for while the page is on its way wait for it', !!(await d2).r && asked(w).length === 2, asked(w).length);
    await w.wait(w.al.warmMedia(3, new AbortController().signal)); ok('a page only fetched ahead leaves the heavy parts out', !/characters\(/.test(w.log.at(-1).q) && asked(w).length === 3, w.log.at(-1).q?.slice(0, 80));
    const c = open(w, 3); await w.wait(c.p); const d3 = await settle(w, w.detail.detailOf(3, 'Show 3', false)); ok('… opened, they are asked for alone', !!d3.r && asked(w).length === 4, asked(w).length);
    for (let i = 10; i < 40; i++) { await w.wait(w.al.media(i, { whole: true })); await w.run(4000); }
    const n = asked(w).length; await settle(w, w.detail.detailOf(10, 'Show 10', false)); ok('kept on the device past those held in memory', asked(w).length === n);
  }
  // ------------------------------------------------ opened again
  {
    const w = await world(); w.entries.set(1, entry(5)); await w.wait(open(w, 1).p); await w.run(HOUR); w.entries.set(1, entry(9)); w.lat = () => 5000;
    const a = open(w, 1); await w.run(900); ok(`an hour later, AniList slow: the kept page at once (${a.painted[0]?.at} ms), said to be a copy`, a.painted.length === 1 && a.painted[0].at < 100 && a.painted[0].kept && a.painted[0].progress === 5 && a.said === 'kept', a.painted.map((x) => [x.at, x.kept, x.progress]));
    await w.wait(a.p); ok('… then AniList’s own', a.painted.length === 2 && !a.painted[1].kept && a.painted[1].progress === 9, a.painted.map((x) => [x.at, x.kept, x.progress]));
    await w.run(HOUR); w.online = false; w.down = true; const b = open(w, 1); await w.wait(b.p); ok('offline: the kept page, and the reason beside it', b.painted.length === 1 && w.al.faultKind(b.err) === 'offline', [b.painted.length, w.al.faultKind(b.err)]);
    const d = await settle(w, w.detail.detailOf(1, 'Show 1', false)); ok('… with its characters and scores', !!d.r, String(d.e)); w.online = true; w.down = false; w.lat = () => 300;
    // (Another account: the page, without the first one's entry.)
    w.localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 9002, name: 'Another', scoreFormat: 'POINT_10' })); w.entries.clear(); const c = open(w, 1); await w.wait(c.p); ok('another account: the kept page without the first one’s entry', c.painted.length === 2 && c.painted[0].kept && c.painted[0].progress === undefined, c.painted.map((x) => [x.kept, x.progress]));
  }
  // ------------------------------------------------ the further facts past their day
  {
    const w = await world(); await w.wait(open(w, 1).p); await w.run(26 * HOUR); await w.wait(w.al.warmMedia(1, new AbortController().signal)); await w.run(1000); const n = asked(w).length; const olds = [];
    const d = await settle(w, w.detail.detailOf(1, 'Show 1', false, {}, (x) => olds.push(x))); ok('a day later, the page fetched ahead without them: the kept facts at once, and asked for again', olds.length === 1 && !!d.r && asked(w).length === n + 1 && /characters\(/.test(w.log.at(-1).q), [olds.length, asked(w).length - n]);
    await settle(w, w.detail.detailOf(1, 'Show 1', false, {}, (x) => olds.push(x))); ok('… once a day', olds.length === 1 && asked(w).length === n + 1);
    await w.run(26 * HOUR); w.down = true; const f = await settle(w, w.detail.detailOf(1, 'Show 1', false, {}, (x) => olds.push(x))); ok('… AniList away: the kept ones are the answer, no failure', olds.length === 2 && !!f.r && !f.e, String(f.e)); w.down = false;
  }
  // ------------------------------------------------ changed again while the older change is on its way
  {
    const w = await world(); const later = async (x, was) => { w.down = true; await settle(w, w.al.saveOrQueue(1, x, was)); w.down = false; };
    w.entries.set(1, entry(5)); await later(entry(6), entry(5)); w.lat = () => 5000; const f = w.al.flushPending(); await w.run(6000);
    // (Its first change is being written; the next one is marked, and AniList does not take it.)
    const s = w.settings.anilistPending; s[1] = { entry: entry(7, { status: 'PAUSED' }), was: s[1].was, tries: 0 }; await w.wait(f); w.lat = () => 300;
    ok('a second change marked while the first is sent: still waiting to be sent', w.settings.anilistPending[1]?.entry.progress === 7 && w.settings.anilistPending[1].was.progress === 6, w.settings.anilistPending);
    await w.run(60000); await w.wait(w.al.flushPending()); ok('… and sent', w.entries.get(1).progress === 7 && w.entries.get(1).status === 'PAUSED' && !Object.keys(w.settings.anilistPending).length, [w.entries.get(1), w.settings.anilistPending]);
  }
  // ------------------------------------------------ the library read another number for it
  {
    const w = await world(); w.entries.set(1, entry(5)); await w.wait(open(w, 1).p); await w.run(60e3); const n = asked(w).length; await w.wait(open(w, 1).p); ok('opened again within ten minutes: not asked for', asked(w).length === n);
    w.entries.set(1, entry(9)); w.al.forgetMedia(1); const a = open(w, 1); await w.wait(a.p); ok('its entry changed on another device: painted at once all the same, and AniList asked', a.painted.length === 2 && a.painted[0].kept && a.painted[0].at < 100 && a.painted[1].progress === 9 && !a.painted[1].kept, a.painted.map((x) => [x.at, x.kept, x.progress]));
  }
  // ------------------------------------------------ the copy says 5, AniList 9, the user marks 6
  {
    const w = await world(); const mark = async () => { w.entries.set(1, entry(5)); await w.wait(w.al.media(1, undefined, true)); await w.run(HOUR); w.entries.set(1, entry(9)); };
    await mark(); w.lat = () => 5000; const a = open(w, 1); await w.run(500); const shown = a.painted[0].v.entry; w.lat = () => 300;
    const s = await settle(w, w.al.saveOverKept(1, { ...shown, progress: 6 }, shown)); ok('5 on the copy, 9 on AniList, 6 marked: AniList does not end at 6', w.entries.get(1).progress === 9 && s.r.sent && s.r.entry.progress === 9, [w.entries.get(1), s.r]);
    await w.wait(a.p); ok('… nor does the page’s late answer bring another', a.painted.at(-1).progress === 9);
    // Raised past AniList's
    await mark(); await settle(w, w.al.saveOverKept(1, { ...entry(5), progress: 11 }, entry(5))); ok('11 marked: 11', w.entries.get(1).progress === 11);
    // Lowered on the copy
    await mark(); await settle(w, w.al.saveOverKept(1, { ...entry(5), progress: 4 }, entry(5))); ok('4 marked on the copy of 5: AniList’s 9 stays', w.entries.get(1).progress === 9);
    // AniList not to be reached: kept, and put on its entry later
    await mark(); w.down = true; const n = w.saves.length; const k = await settle(w, w.al.saveOverKept(1, { ...entry(5), progress: 6 }, entry(5))); ok('AniList away: kept to be sent, nothing lost', k.r && !k.r.sent && w.saves.length === n && Object.keys(w.settings.anilistPending).length === 1, k);
    const o = open(w, 1); await w.wait(o.p); ok('… the kept page shows the change that waits', o.painted[0].progress === 6, o.painted.map((x) => x.progress));
    w.down = false; await w.run(1000); await w.wait(w.al.flushPending()); ok('… sent later on AniList’s own entry: still 9', w.entries.get(1).progress === 9 && !Object.keys(w.settings.anilistPending).length, [w.entries.get(1), w.settings.anilistPending]);
    // The mirror's page, while AniList is not asked: it cannot say whether he has it on his list
    const mw = await world({ source: 'mirror', storage: { 'kt.cache.malToAl': JSON.stringify({ 501: 1 }) }, other: () => ({ body: JSON.stringify({ data: { mal_id: 501, title: 'Show 1', titles: [], episodes: 12 } }) }) }); mw.entries.set(1, { ...entry(9), status: 'PAUSED', score: 8 }); const mp = await settle(mw, mw.al.media(1));
    const how = mp.r.kept !== undefined ? mw.al.saveOverKept : mw.al.saveOrQueue; /* (as views/cardActions.ts and animeEntry.ts choose) */ await settle(mw, how(1, { status: 'PLANNING', progress: 0, score: 0 }, null)); ok('changed on the mirror’s page: the entry there is keeps its chapters and its score', mp.r.mirror && !mp.r.entry && mw.entries.get(1).progress === 9 && mw.entries.get(1).score === 8, [mp.r?.mirror, mw.entries.get(1)]); globalThis.__w = w;
    // A card that shows no entry
    await mark(); const p = await settle(w, w.al.planIfNew(1)); ok('«Plan to watch» on a card without its entry: the entry there is stays', w.entries.get(1).progress === 9 && w.entries.get(1).status === 'CURRENT' && p.r.entry.progress === 9, w.entries.get(1));
    const q = await settle(w, w.al.planIfNew(8)); ok('… one that is new is added', w.entries.get(8)?.status === 'PLANNING' && q.r.sent);
  }
  // ------------------------------------------------ an answer asked for before the save
  {
    const w = await world(); w.entries.set(1, entry(5)); await w.wait(open(w, 1).p); await w.run(HOUR);
    // (AniList reads the entry as it was, and its answer takes four seconds.)
    const old = JSON.parse(JSON.stringify(entry(5))); let hold = true; w.lat = (e) => (hold && !e.mutation && /characters\(/.test(e.q) ? 4000 : 200); w.answer = (q, v) => (hold && /characters\(/.test(q) ? { Media: { ...require('./helpers/alnode.cjs').show(v.id), mediaListEntry: old } } : null);
    const a = open(w, 1); await w.run(500); await settle(w, w.al.saveOrQueue(1, { ...entry(5), progress: 7 }, entry(5))); ok('saved while the page is asked for', w.entries.get(1).progress === 7);
    await w.wait(a.p); ok('the late answer keeps the entry just saved', a.painted.at(-1).progress === 7 && !a.painted.at(-1).kept, a.painted.map((x) => x.progress)); hold = false;
    const b = open(w, 1); await w.wait(b.p); ok('… and so does the kept page', b.painted[0].progress === 7, b.painted.map((x) => x.progress));
  }
  // ------------------------------------------------ the merge
  {
    const { mergeShown } = await import(path.join(__dirname, '..', 'src', 'anime', 'entryMerge.ts')); const d = (y) => ({ year: y, month: 1, day: 1 });
    const is = (what, got, want) => ok(`merge: ${what}`, JSON.stringify(Object.fromEntries(Object.keys(want).map((k) => [k, got[k]]))) === JSON.stringify(want), got);
    is('finished meanwhile, one more marked: stays finished', mergeShown(entry(12, { status: 'COMPLETED' }), entry(6), entry(5)), { status: 'COMPLETED', progress: 12 });
    is('a status chosen is taken, progress kept', mergeShown(entry(9), entry(5, { status: 'DROPPED' }), entry(5)), { status: 'DROPPED', progress: 9 });
    is('a score chosen is taken, one not touched stays', mergeShown(entry(9, { score: 8 }), entry(5, { score: 7 }), entry(5)), { score: 7, progress: 9 });
    is('… stays', mergeShown(entry(9, { score: 8 }), entry(6), entry(5)), { score: 8 });
    is('lowered from what AniList has', mergeShown(entry(5), entry(4), entry(5)), { progress: 4 });
    is('no entry on the page, one on AniList: its start stays', mergeShown(entry(9, { startedAt: d(2020), status: 'PAUSED' }), { status: 'CURRENT', progress: 1, score: 0, startedAt: d(2026) }, undefined), { status: 'PAUSED', progress: 9, startedAt: d(2020) });
    is('none on AniList: as wanted', mergeShown(undefined, { status: 'CURRENT', progress: 1, score: 0 }, undefined), { status: 'CURRENT', progress: 1 });
    is('a date changed by hand is taken, notes not touched stay', mergeShown(entry(5, { startedAt: d(2020), notes: 'new' }), entry(5, { startedAt: d(2021), notes: 'old' }), entry(5, { startedAt: d(2020), notes: 'old' })), { startedAt: d(2021), notes: 'new' });
  }
  // ------------------------------------------------ the kept lists
  {
    /** A small store: refuses the first `no` openings. */
    const store = (no) => { const data = new Map(); const later = (f) => setImmediate(f); let opened = 0;
      const req = (f) => { const r = {}; later(() => { r.result = f(); r.onsuccess?.(); }); return r; };
      const os = { put: (v, k) => req(() => { data.set(k, v); }), delete: (k) => req(() => { data.delete(k); }), clear: () => req(() => { data.clear(); }), openCursor: () => { const xs = [...data]; let i = -1; const r = {}; const next = () => later(() => { i++; r.result = i < xs.length ? { key: xs[i][0], value: xs[i][1], continue: next } : null; r.onsuccess?.(); }); next(); return r; } };
      return { data, get opened() { return opened; }, idb: { open: () => { const r = {}; const bad = opened++ < no; later(() => { if (bad) { r.onerror?.(); return; } r.result = { objectStoreNames: { contains: () => true }, transaction: () => ({ objectStore: () => os }), close: () => undefined }; r.onsuccess?.(); }); return r; } } }; };
    const T = Date.UTC(2026, 11, 23, 12, 0, 0); const idx = JSON.stringify({ 'discover:v2:0': { at: T, n: 90 }, 'list:CURRENT': { at: T, n: 90 } });
    const s = store(1); s.data.set('discover:v2:0', { at: T, data: { a: 1 } }); s.data.set('list:CURRENT', { at: T, data: [1] });
    const w = await world({ indexedDB: s.idb, storage: { 'kt.cache.animeIdx': idx, 'kt.cache.animeUid': '9001' } }); await w.wait(w.lists.ready());
    ok('a store that refuses to open: the index of what it keeps stays', Object.keys(JSON.parse(w.localStorage.getItem('kt.cache.animeIdx'))).length === 2 && !w.lists.cached('list:CURRENT'), w.localStorage.getItem('kt.cache.animeIdx'));
    await w.run(9000); ok('… and is read a little later', w.lists.cached('discover:v2:0')?.v.a === 1 && w.lists.cached('list:CURRENT')?.v[0] === 1, [s.opened, w.localStorage.getItem('kt.cache.animeIdx')]);
    w.localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 9002, name: 'Another', scoreFormat: 'POINT_10' })); w.window.dispatchEvent(new Event('kt-al-account')); await w.run(100);
    ok('another account signed in: the first one’s lists let go at once, Discover kept', !w.lists.cached('list:CURRENT') && !!w.lists.cached('discover:v2:0') && !s.data.has('list:CURRENT'), [...s.data.keys()]);
  }
  // ------------------------------------------------ what a page fetches ahead of need, and the page put aside
  {
    const w = await world({ entry: `export * as al from './anilist'; export * as ahead from './anime/idleWarm';` }); const page = { isConnected: true }; const stop = new AbortController(); const ran = [];
    w.ahead.idleWarm(page, [() => ran.push(w.now()), () => ran.push(w.now())], stop.signal); w.ahead.whenShown(page, 5000, stop.signal, () => ran.push('row'));
    await w.run(4000); page.isConnected = false; await w.run(60000); ok('a page put aside after four seconds: nothing fetched ahead for it, however long', !ran.length, ran);
    const at = w.now(); page.isConnected = true; await w.run(5500); ok('… back on screen, its time begins again: what waits five seconds not before them', !ran.includes('row'), ran);
    await w.run(9000); ok('… and then it goes on', ran.includes('row') && ran.filter((x) => x !== 'row').length > 0 && ran.every((x) => x === 'row' || x > at + 8000), [at, ran]);
    stop.abort(); const n = ran.length; await w.run(30000); ok('the page left for good: what is left is not fetched', ran.length === n, ran);
  }
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
