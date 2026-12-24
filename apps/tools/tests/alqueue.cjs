// node tests/alqueue.cjs : nothing of the Anime section waits for no reason — the queue of every AniList request
// (src/anime/rateQueue.ts, batcher.ts) and the app's own AniList layer (src/anilist.ts) in plain node, on a made-up
// clock, against a made-up AniList of 30 requests a minute (tests/helpers/alnode.cjs). No browser, no network.
// How AniList counts its minute is not known, so every case is run against one that counts a rolling minute, one that
// counts a fixed one and one that forgets in clumps (as measured), and none of them may ever refuse a request.
const path = require('node:path'); const url = require('node:url'); const { world } = require('./helpers/alnode.cjs');
let fails = 0; const ok = (name, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); if (!c) fails++; };
const COUNTS = ['rolling', 'fixed', 'clumps'];
const only = process.argv[2];

/** Asks for things at given moments and notes how long each took. */
function player(w) {
  const log = [];
  const ask = (name, f) => { const e = { name, at: w.now() }; log.push(e); f().then((v) => { e.took = w.now() - e.at; e.v = v; }, (x) => { e.err = String(x && x.message || x); e.kind = x && x.kind; e.took = w.now() - e.at; }); return e; };
  return { log, ask, slow: (ms) => log.filter((e) => e.err || e.took === undefined || e.took > ms).map((e) => [e.name, e.took ?? 'never', e.err]) };
}

(async () => {
  // ------------------------------------------------ the queue's rules on their own
  {
    const Q = await import(url.pathToFileURL(path.join(__dirname, '..', 'src/anime/rateQueue.ts')).href); const tick = () => new Promise((r) => setTimeout(r, 5));
    const hold = () => { let go; const p = new Promise((r) => { go = r; }); return { p, go }; };
    const mk = (cap, left) => { const q = Q.makeQueue({ name: 'T', perMin: 6000, burst: 50, concurrency: 2 }); if (cap) q.limit(cap, left); return q; };
    { const q = mk(30, 6); ok('what is left is believed: 6 left of 30 — a request of one goes, one of ten waits', q.heldFor(1, 1) === 0 && q.heldFor(1, 10) > 0, [q.heldFor(1, 1), q.heldFor(1, 10)]);
      const big = q.run('big', async () => 'big', { cost: 10 }); let bigDone = false; big.then(() => { bigDone = true; }); const small = await q.run('small', async () => 'small'); await tick();
      ok('one that does not fit the minute never holds up a cheaper one asked for after it', small === 'small' && !bigDone); 
      q.limit(30, 29); await q.run('x', async () => 1); await tick(); ok('told of more left than counted: the oldest are forgotten, and what waited goes', bigDone && q.heldFor(1, 10) === 0, [bigDone, q.heldFor(1, 10)]); }
    { const q = mk(30, 2); let told = []; const p = q.run('bg', async () => 1, { prio: 2, onWait: (ms) => told.push(ms) }); void p; await tick(); ok('a wait for the minute is told, not only a pause', told.length === 1 && told[0] > 1000 && q.paused() === 0, told);
      let e; try { await q.run('q', async () => 1, { quick: true, cost: 5 }); } catch (x) { e = x; } ok('`quick`: a wait for the minute is refused at once, like a pause', Q.isLimited(e));
      const v = await q.run('own', async () => 'sent', { prio: 0 }); ok('two of the minute are kept for the user’s own action', v === 'sent' && q.heldFor(1, 1) > 0);
      q.limit(30, 0); try { e = null; await q.run('own2', async () => 'sent', { prio: 0, maxTries: 1 }); } catch (x) { e = x; } ok('his change, the minute used up: told at once (kept, sent later), not sent into a refusal', Q.isLimited(e)); }
    { const q = mk(30, 30); const a = hold(), b = hold(); void q.run('b1', () => a.p, { prio: 2 }); void q.run('b2', () => b.p, { prio: 2 }); await tick(); const pg = await Promise.race([q.run('page', async () => 'page'), tick().then(tick)]); ok('two background requests that hang leave a place for the page', pg === 'page'); a.go(); b.go(); }
    { const q = mk(30, 30); const c = new AbortController(); const hs = [hold(), hold()]; hs.forEach((h, i) => void q.run('old' + i, () => h.p, { signal: c.signal }).catch(() => undefined)); await tick();
      const own = await Promise.race([q.run('save', async () => 'saved', { prio: 0 }), tick().then(tick)]); ok('two of a page’s requests that hang: a save still goes at once', own === 'saved');
      const next = q.run('next', async () => 'next'); let got; next.then((v) => { got = v; }); await tick(); const before = got; c.abort(); await tick(); ok('the page left: its running requests give their places back', before === undefined && got === 'next', [before, got]); }
    { const q = mk(); let k = 0; const t0 = Date.now(); const v = await Promise.all([q.run('r', async (me) => { if (k++ === 0) { q.limit(30, 0, me); q.pause(60); throw Q.requeue(new Error('429')); } q.limit(30, 29, me); return 'again'; }, { prio: 0 }), q.run('s', async () => 'second')]); ok(`after a refusal’s pause one request goes alone and its answer opens the rest (${Date.now() - t0} ms)`, v[0] === 'again' && v[1] === 'second' && Date.now() - t0 < 2000, v); }
  }
  for (const count of COUNTS) {
    if (only && only !== count) continue;
    // ---------------------------------------------- Discover, the studio list, two searches and the schedule in one minute
    {
      const w = await world({ count }); const { ask, log, slow } = player(w); const { al } = w;
      ask('Discover', () => al.discover(false, {})); ask('my list', () => al.myList(undefined, {})); await w.run(1500);
      const bg = new AbortController(); const want = Array.from({ length: 12 }, (_, i) => ({ key: `g:G${i}`, filter: `genre: "G${i}"` }));
      void al.tileArt(want, { signal: bg.signal }).catch(() => undefined); const more = []; void al.famousStudios({ signal: bg.signal }).catch(() => undefined); await w.run(3500);
      ask('studio list', () => al.studioList({ more: (v) => more.push(v.length) }).then((v) => v.length)); await w.run(1000); ask('search: a genre', () => al.searchBy({ genres: ['Action'] }, 1, {})); await w.run(4000); ask('search: words', () => al.searchBy({ q: 'Frieren' }, 1, {})); await w.run(8000); ask('schedule', () => al.airing(1, 2, {})); await w.run(120000);
      ok(`${count}: Discover, the studio list, two searches and the schedule in one minute: each within 2 s, none refused (${log.map((e) => `${e.name} ${e.took}`).join(', ')} ms)`, !slow(2000).length && w.refused === 0, [slow(2000), w.refused]);
      const s = log.find((e) => e.name === 'studio list'); ok(`${count}: the studio list: its first hundred at once, the rest behind them (${s.v}, ${more.join(', ')})`, s.v === 100 && more.at(-1) === 500, [s.v, more]);
    }
    // ---------------------------------------------- the picker closed again at once
    {
      const w = await world({ count }); const { ask, slow } = player(w); const { al } = w; const c = new AbortController(); const s = ask('studio list', () => al.studioList({ signal: c.signal })); await w.run(400); c.abort(); const n = w.log.length; ask('a search', () => al.searchBy({ genres: ['Action'] }, 1, {})); await w.run(60000);
      ok(`${count}: the studio picker closed: nothing more of the list asked for (${w.log.length - n - 1}), the next search not held up`, s.took < 500 && w.log.length - n <= 2 && !slow(2000).length, [w.log.length - n, slow(2000)]);
      const s2 = ask('opened again', () => al.studioList().then((v) => v.length)); await w.run(60000); ok(`${count}: … opened again: what was read is there at once`, s2.took === 0 && s2.v >= 100, s2);
    }
    // ---------------------------------------------- five shows opened one after another
    {
      const w = await world({ count }); const { ask, log, slow } = player(w); const { al, detail } = w;
      for (let i = 1; i <= 5; i++) {
        const c = new AbortController(); const n = { signal: c.signal, whole: true };
        ask(`show ${i}`, () => al.media(i, n)); await w.run(700); ask(`its people and scores ${i}`, () => detail.detailOf(i, '', false, n)); ask(`its discussions ${i}`, () => detail.threadsOf(i, 1, n));
        // (Its other seasons, read behind it one after another.)
        void (async () => { for (let k = 1; k <= 4; k++) await al.gql(`query ($id: Int) { Media(id: $id, type: ANIME) { id seasons${k} } }`, { id: i }, true, false, { ...n, prio: 2 }); })().catch(() => undefined);
        await w.run(4300); c.abort();
      }
      await w.run(30000);
      ok(`${count}: five shows opened one after another: every page and part within 2 s, none refused (${Math.max(...log.map((e) => e.took ?? 1e9))} ms at most, ${w.log.length} requests)`, !slow(2000).length && w.refused === 0, [slow(2000), w.refused]);
    }
    // ---------------------------------------------- someone else on the same network has used most of the minute
    {
      const w = await world({ count }); const { ask } = player(w); const { al } = w; w.others(24); const waits = [];
      const a = ask('Discover', () => al.discover(false, { onWait: (s) => waits.push(s) })); await w.run(3000); const s = ask('a search', () => al.searchBy({ genres: ['Action'] }, 1, { onWait: (x) => waits.push(x) })); await w.run(150000);
      ok(`${count}: 24 of the 30 used by another app: the one refusal is waited out, both answered in the end (${a.took}, ${s.took} ms, refused ${w.refused})`, !a.err && !s.err && a.took !== undefined && s.took !== undefined && w.refused <= 1, [a, s, w.refused]);
    }
  }
  // ------------------------------------------------ requests that hang
  {
    const w = await world(); const { ask } = player(w); const { al } = w; await w.wait(al.media(1));
    w.hang = (e) => /Hang/.test(e.q); for (let i = 0; i < 2; i++) void al.gql(`query { Hang${i} { id } }`, {}, true, false, { prio: 2 }).catch(() => undefined);
    await w.run(1000); const pg = ask('page', () => al.media(2, {})); const sv = ask('save', () => al.saveOrQueue(3, { status: 'CURRENT', progress: 4, score: 0 }, null)); await w.run(3000);
    ok(`two background requests that hang hold up neither the page opened nor a save (${pg.took}, ${sv.took} ms)`, pg.took < 1000 && sv.took < 1000 && sv.v && sv.v.sent, [pg, sv]);
  }
  // ------------------------------------------------ a bad connection, no connection, a mirror with nothing
  {
    const t = async (w, p) => { const r = { at: w.now() }; p.then((v) => { r.v = v; }, (e) => { r.err = w.al.faultKind(e); }); await w.wait(p); return { ...r, ms: w.now() - r.at }; };
    { const w = await world({ source: 'auto' }); w.down = true; const tries = []; for (const gap of [1000, 2000, 0]) { tries.push(await t(w, w.al.discover(false))); await w.run(gap); }
      ok(`cut: Discover asked three times in four seconds: each fails at once, for its own reason (${tries.map((x) => x.ms)} ms)`, tries.every((x) => x.ms < 500 && x.err === 'cut') && w.al.heldFor() === 0, tries);
      w.down = false; const back = await t(w, w.al.discover(false)); ok(`cut: … and the connection back, it is not held by the app's own pace (${back.ms} ms)`, back.ms < 1000 && back.v?.trending.length === 20, back); }
    // (AniList's limit known, as it is after its first answer: what never reached it is not counted in its minute either.)
    { const w = await world({ source: 'auto' }); await w.wait(w.al.media(1)); w.down = true; const tries = []; for (let i = 0; i < 6; i++) { tries.push(await t(w, w.al.discover(false))); await w.run(1000); }
      ok(`cut, AniList's limit known: Discover asked six times: each fails at once, for its own reason (${tries.map((x) => x.ms)} ms)`, tries.every((x) => x.ms < 500 && x.err === 'cut') && w.al.heldFor() === 0, tries);
      w.down = false; const back = await t(w, w.al.discover(false)); ok(`cut, AniList's limit known: … answered as soon as the connection is back (${back.ms} ms)`, back.ms < 1000 && back.v?.trending.length === 20 && !w.refused, back); }
    { const w = await world({ source: 'auto', other: () => 'hang' }); w.down = true; w.online = false; const r = await t(w, w.al.discover(false)); ok(`offline: said at once, the mirror not waited for (${r.ms} ms)`, r.ms < 100 && r.err === 'offline', r); }
    { const w = await world({ source: 'auto', other: () => ({ ms: 50, body: '{"data":[],"pagination":{"has_next_page":false}}' }) }); w.al.alQueue.pause(9000); const r = await t(w, w.al.airing(0, 1e10)); ok(`AniList held, the mirror with an empty schedule: AniList's own is waited for, not «no results» (${r.ms} ms)`, r.v?.length === 20 && r.ms >= 9000, [r.ms, r.v?.length, r.err]); }
  }
  // ------------------------------------------------ pages left quickly
  {
    const w = await world({ lat: 1500 }); const { al } = w; const n0 = w.log.length;
    for (let i = 1; i <= 8; i++) { const c = new AbortController(); al.media(100 + i, { signal: c.signal }).catch(() => undefined); await w.run(120); c.abort(); }
    const last = player(w).ask('the last', () => al.media(200, {})); await w.run(6000);
    ok(`eight shows passed through in a second: those not sent yet are never asked for (${w.log.length - n0} requests), the one stayed on comes in ${last.took} ms`, w.log.length - n0 <= 5 && last.took < 3200, [w.log.length - n0, last.took]);
  }
  // ------------------------------------------------ the hosts of a show's other ids and of its episodes' pictures
  {
    const ARM = JSON.stringify({ kitsu: 11, anidb: 22, imdb: 'tt1' }); const ZIP = JSON.stringify({ mappings: { kitsu_id: 11, anidb_id: 22, imdb_id: 'tt1' }, episodes: { 1: { image: 'a', title: { en: 'One' } } } });
    const ids = async (arm, zip) => { const how = { arm, zip }; const w = await world({ other: (u) => (u.includes('haglund') ? how.arm : how.zip) }); const t = async (p) => { let v; const at = w.now(); void p.then((x) => { v = x; }); await w.wait(p, 60000); return { v, ms: w.now() - at }; }; return { w, how, ask: () => t(w.al.idsOf(5)), art: () => t(w.al.episodeArt(5)) }; };
    { const x = await ids({ ms: 200, body: ARM }, 'hang'); const r = await x.ask(); ok(`ids: the first host answers: the second is not asked (${r.ms} ms)`, r.ms < 400 && r.v.kitsu === 11 && x.w.log.length === 1, r); }
    { const x = await ids('hang', { ms: 200, body: ZIP }); const r = await x.ask(); ok(`ids: the first host hangs: the second beside it after 1.5 s (${r.ms} ms)`, r.ms < 2000 && r.v.kitsu === 11 && r.v.imdb === 'tt1', r); }
    { const x = await ids('hang', 'hang'); const r = await x.ask(); ok(`ids: both hang: no more than six seconds (${r.ms} ms)`, r.ms <= 6100 && !r.v.kitsu, r); x.how.arm = { ms: 100, body: ARM }; const r2 = await x.ask(); ok('… and the next asking asks again', r2.v.kitsu === 11, r2); }
    { const x = await ids({ status: 503 }, { ms: 100, status: 404 }); await x.ask(); const n = x.w.log.length; await x.ask(); ok('ids: one host down, the other does not know it: not remembered as «none»', x.w.log.length > n); }
    { const x = await ids({ ms: 100, body: '{}' }, { ms: 100, status: 404 }); await x.ask(); const n = x.w.log.length; await x.ask(); ok('ids: neither host knows it: not asked again', x.w.log.length === n); }
    { const x = await ids(null, 'hang'); const r = await x.art(); x.how.zip = { ms: 100, status: 500 }; const r2 = await x.art(); x.how.zip = { ms: 100, body: ZIP }; const r3 = await x.art(); ok(`episodes: a host that hangs is given up after 8 s, one that fails is asked again (${r.ms} ms)`, r.ms <= 8100 && r.v.size === 0 && r2.v.size === 0 && r3.v.get(1)?.title === 'One', [r.ms, r3.v?.size]); }
  }
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
