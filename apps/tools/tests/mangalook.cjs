// node tests/mangalook.cjs: looking for new chapters without anybody feeling it (src/manga/updates.ts), against made-up
// sources with made-up works:
//  1. a list that is as it was: said by the engine in one word, not read, not compared, written down with many others at
//     once; read again as soon as the list, or what it is read with, is another; an engine of before is asked as before;
//  2. the day a work was looked at, its failures and its next chapter's day are counted on all the same;
//  3. what a round tells those who watch it, and how often it writes, does not grow with the works;
//  4. nothing by itself while someone reads: it ends where it is and goes on later;
//  5. what is set at first: Wi-Fi only, no work with chapters left to read, none not begun.
const F = require('./helpers/mangaShelfFake.cjs'); const { ok, done, entry, chapters, T0 } = F; const DAY = 864e5, HOUR = 36e5;
const P = (o = {}) => ({ every: 12, wifi: false, unmetered: false, charging: false, battery: true, cats: { in: [], out: [] }, unread: false, finished: true, unstarted: false, early: true, facts: false, notify: true, ...o });
const only = (...ids) => ({ sourceRefs: ids.map((s) => ({ sourceId: s, url: `/m/${s}`, edition: 'main', linkedBy: 'id' })) });

/** The engine's `/look`: a list by its mark. */
function looks(E, L) {
  E.words = []; E.moved = async (id, url, known, signal) => { const l = await E.chapters(id, url, signal), hash = L.short(JSON.stringify(l.map((c) => [c.url, c.name]))); const same = hash === known; E.words.push(same ? 'same' : 'list'); return same ? { hash, same } : { hash, items: l }; }; return E;
}
/** The app's storage, with what is written to it counted. */
function store(K) { const m = K.inMemory(), io = { tx: 0, keys: [], clear() { io.tx = 0; io.keys = []; } }; K.useBacking({ ...m, write: (ops) => { io.tx++; io.keys.push(...ops.map((o) => o[0].replace(/^manga\.lib:[^:]*:/, ''))); return m.write(ops); } }); return io; }

(async () => {
  const M = await F.load(['updates', 'engine', 'keep', 'known', 'latest', 'upcoming', 'updateRun']); const { updates: U, keep: K, known: N, latest: L } = M;
  const make = (entries, o = {}) => { const io = store(K), E = looks(F.engine(M), L), lib = F.library(M, entries), X = { io, E, lib, now: T0, langs: ['en'], found: [] }; const deps = { engine: E, library: lib, sources: E.sources, langs: () => X.langs, prefs: () => P(o.prefs), now: () => X.now, saveEvery: 1e9, tellEvery: 0, onFound: (f) => X.found.push(f), ...o.deps }; X.deps = deps; X.U = new U.Updates(deps); return X; };

  // ---- 1 and 2: one work
  {
    const X = make([entry(1, only('s1'))]), key = 'al:1', url = 's1|/m/s1'; X.E.lists[url] = chapters(1, 5); await X.U.start(); const a = await N.infoOf(key); ok('the first look reads the list and keeps its mark', X.E.words.join() === 'list' && !!a.from.s1.h && a.total === 5 && X.found.length === 0, a);
    X.now += 7 * DAY; X.io.clear(); const known = await K.keep().get(N.knownKey(key)); await X.U.start({ by: 'auto' }); const b = await N.infoOf(key); ok('as it was: one word, and of the work only its own small record is written', X.E.words.join() === 'list,same' && !X.io.keys.some((k) => /^(known|log|told|due)/.test(k)) && X.io.keys.filter((k) => k === N.infoKey(key)).length === 1 && JSON.stringify(await K.keep().get(N.knownKey(key))) === JSON.stringify(known), X.io.keys);
    ok('… with the day it was looked at, and all that was known of it', b.checkedAt === X.now && b.from.s1.at === X.now && b.from.s1.top === 5 && b.total === 5 && b.next >= a.next, b); ok('… and the round counts it as done', X.U.state.done === 1 && X.U.state.left.length === 0 && !!X.U.state.ended && !X.U.state.troubles.length, X.U.state);
    X.E.lists[url] = chapters(1, 6, { at: (n) => (n === 6 ? X.now : T0 - (5 - n) * 7 * DAY) }); X.now += DAY; await X.U.start(); ok('one more chapter: the list, and it is told', X.E.words.at(-1) === 'list' && X.found.length === 1 && X.found[0].rows[0].n === 6, X.found);
    const words = X.E.words.length; X.langs = ['ar', 'en']; X.now += 7 * DAY; await X.U.start(); X.langs = ['en']; ok('read in another language: read again, though it is as it was', X.E.words.length === words + 1 && X.E.words.at(-1) === 'list', X.E.words);
    X.now += 7 * DAY; await X.U.start(); await K.keep().change(N.infoKey(key), (i) => ({ ...i, groupsOut: ['Group B'] })); X.now += 7 * DAY; await X.U.start(); ok('a group left out: read again', X.E.words.slice(-2).join() === 'list,list', X.E.words);
    X.now += 60 * DAY; await X.U.start(); const c = await N.infoOf(key); ok('its day went by, and again nothing: its next day is counted anew from its chapters', X.E.words.at(-1) === 'same' && c.next >= X.now - DAY && (c.paused || c.next > b.next), [new Date(X.now), new Date(c.next), c]);
    await K.keep().change(N.infoKey(key), (i) => ({ ...i, from: { s1: { ...i.from.s1, fails: 2 } } })); X.now += 7 * DAY; await X.U.start(); ok('it answered: its failures are over', (await N.infoOf(key)).from.s1.fails === undefined);
  }
  { const X = make([entry(1, only('s1'))]); X.E.lists['s1|/m/s1'] = chapters(1, 5); delete X.E.moved; await X.U.start(); X.now += 7 * DAY; X.E.lists['s1|/m/s1'] = chapters(1, 6, { at: () => X.now }); await X.U.start(); const i = await N.infoOf('al:1'); ok('an engine that knows nothing of it: asked as before', X.found.length === 1 && i.from.s1.h === undefined && i.total === 6, i); }
  { const X = make([{ ...entry(1, only('s1', 's2')) }]); X.E.lists['s1|/m/s1'] = chapters(1, 5); X.E.lists['s2|/m/s2'] = chapters(1, 5); await X.U.start({ only: ['al:1'] }); X.E.words.length = 0; X.now += DAY; await X.U.start({ only: ['al:1'] }); ok('asked for by hand at all its sources: read, so that it is learned which of them is first', X.E.words.join() === 'list,list', X.E.words); }

  // ---- 3: many works
  {
    const es = Array.from({ length: 300 }, (_, i) => entry(i + 1, { sourceRefs: [{ sourceId: ['s1', 's2', 's4'][i % 3], url: `/w${i}`, edition: 'main', linkedBy: 'id' }] })); const X = make(es, { deps: { tellEvery: 500 } }); X.E.wait = 0; X.E.chapters = async (id, url) => { await null; return chapters(1, 30, { at: (n) => T0 - (30 - n) * 7 * DAY }).map((c) => ({ ...c, url: `${url}${c.url}` })); };
    await X.U.start(); let told = 0; X.U.on(() => told++); X.E.words.length = 0; X.now += 7 * DAY; X.io.clear(); const t = Date.now(); const s = await X.U.start({ by: 'user' }); ok('three hundred works as they were: written in a few turns, told a few times', X.E.words.every((w) => w === 'same') && X.E.words.length === 300 && s.done === 300 && X.io.tx <= 300 / 40 + 5 && told <= 4 + (Date.now() - t) / 500, [X.io.tx, told, s.done]); const all = await N.infos(); ok('… every one of them', [...all.values()].every((i) => i.checkedAt === X.now && i.from[Object.keys(i.from)[0]].at === X.now));
    // Closed between the answers and the writing: they are still to be asked for.
    X.now += 7 * DAY; let n = 0; const real = X.E.chapters; X.E.chapters = async (...a) => { if (++n > 10) await new Promise(() => {}); return real(...a); }; void X.U.start({ by: 'user' }); await new Promise((r) => setTimeout(r, 60)); const run = await K.keep().get('run'); ok('closed before they were written down: still to be asked for', run.left.length === 300 && !run.ended, [run.left.length, run.done]); X.U.stop();
  }

  // ---- 4: while someone reads
  {
    const X = make([entry(1, only('s1')), entry(2, only('s2')), entry(3, only('s4'))], { deps: { reading: () => X.reads, sideBySide: 1 } }); for (const s of ['s1', 's2', 's4']) X.E.lists[`${s}|/m/${s}`] = chapters(1, 5); const real = X.E.chapters; X.E.chapters = async (...a) => { const l = await real(...a); X.reads = true; return l; };
    const s = await X.U.start({ by: 'auto' }); ok('a chapter is opened: the round by the clock ends where it is', s.stopped === 'closed' && s.left.length === 2 && X.E.asked.length === 1, s); X.reads = false; X.E.chapters = real; const r = await X.U.resume(); ok('… and goes on with what is left', r.ended && r.left.length === 0 && X.E.asked.length === 3, r);
    X.reads = true; X.now += 7 * DAY; const h = await X.U.start({ by: 'user' }); ok('begun by hand it goes on beside the reading', h.ended && X.E.asked.length === 6, h);
    const R = M.updateRun; globalThis.document = { querySelector: (q) => (q === '.mr-root' ? {} : null) }; const c = await R.mangaCheck().run({ by: 'clock', signal: new AbortController().signal, conn: {} }); delete globalThis.document; ok('the clock begins none then, and comes again', c.ended === 'cut' && c.why === 'reading', c);
  }

  // ---- 5
  { localStorage.removeItem('kt.manga.updates'); const p = U.updatePrefs.get(); ok('at first: twice a day, Wi-Fi only, nothing left unread, nothing not begun', p.every === 12 && p.wifi && p.unread && p.unstarted && p.finished && p.early && !p.facts && !p.charging, p); U.updatePrefs.set({ ...p, wifi: false, unread: false }); const q = U.updatePrefs.get(); ok('… what he chose stays chosen', !q.wifi && !q.unread && q.unstarted); }
  done();
})().catch((e) => { console.error(e); process.exit(1); });
