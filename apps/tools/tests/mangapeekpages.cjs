// What a chapter's preview fetches, and when (src/manga/peekPages.ts), in node over a made-up engine: nothing before
// start(); only the pictures in sight, two at a time, the first ones first; a place that fails gives way to the next of the
// same upload; a check, no connection or «slow down» stops the rest until it is asked for again; a list that never comes is
// given up; closing stops everything. What was seen is handed to the reader once.
// node tests/mangapeekpages.cjs
const esbuild = require('esbuild'); const path = require('node:path'); let fails = 0;
const same = (what, a, b) => { const x = JSON.stringify(a), y = JSON.stringify(b); console.log((x === y ? 'ok   ' : 'FAIL ') + what + (x === y ? '' : `  ${x} ≠ ${y}`)); if (x !== y) fails++; };
const tick = (ms = 0) => new Promise((ok) => setTimeout(ok, ms));
(async () => {
  const out = await esbuild.build({ stdin: { contents: "export { PeekRun, Shelf, webAt } from './src/manga/peekPages'; export { ChapterPages, PageError, RunSource } from './src/manga/chapterPages';", resolveDir: path.join(__dirname, '..'), loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'error' });
  const m = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require); const { ChapterPages, PeekRun, RunSource, Shelf, webAt, PageError } = m.exports;
  const err = (kind, detail) => Object.assign(new Error(kind), { name: 'EngineError', kind, detail: detail ?? {} });
  /** An engine whose pictures come when they are let through. */
  const world = (o = {}) => {
    const W = { lists: [], pics: [], open: new Map(), most: 0, stopped: [], got: [], lost: [], shelf: new Shelf(), tell: 0 };
    const host = { shelf: W.shelf, listWait: o.listWait, told: () => { W.tell++; }, page: (p, b) => (b ? W.got : W.lost).push(p.at),
      addresses: async (id, url, signal) => { W.lists.push(`${id}|${url}`); if (o.hang?.includes(id)) return new Promise((_, no) => signal.addEventListener('abort', () => { W.stopped.push(`list ${id}`); no(new Error('aborted')); })); const bad = o.bad?.[id]; if (bad) throw typeof bad === 'string' ? err(bad, { url: `https://${id}.example/` }) : bad(); return Array.from({ length: (o.pages?.[url] ?? 12) }, (_, i) => `${id}|${url}|${i}#${W.lists.length}`); },
      picture: (src, signal, _tell, _silent, anew) => new Promise((ok, no) => { W.anew = !!anew; W.pics.push(src.split('#')[0]); W.open.set(src, { ok: () => { W.open.delete(src); ok(new Blob([src])); }, no: (why) => { W.open.delete(src); no(new PageError(why)); } }); W.most = Math.max(W.most, W.open.size); signal.addEventListener('abort', () => { if (W.open.delete(src)) { W.stopped.push(src.split('#')[0]); no(new Error('aborted')); } }); }) };
    W.pass = async (n = 1) => { for (let i = 0; i < n; i++) { [...W.open.values()][0]?.ok(); await tick(); } }; W.all = async () => { while (W.open.size) await W.pass(); }; W.fail = async (why, n = 1) => { for (let i = 0; i < n; i++) { [...W.open.values()][0]?.no(why); await tick(); } };
    W.make = (tries, file) => new PeekRun({ tries, ...(file ? { file } : {}) }, host); return W;
  };
  const at = (id, ...urls) => (urls.length ? urls : ['/c']).map((url) => ({ sourceId: id, url }));

  { // ---------- only when it is open, only what is in sight ----------
    const W = world(), r = W.make([at('A')]); await tick(5); same('nothing is asked before it is opened', [W.lists.length, W.pics.length, r.state], [0, 0, 'idle']);
    r.start(); await tick(); same('then the list, and no picture nobody sees', [W.lists, W.pics.length, r.pages.length, r.whole], [['A|/c'], 0, 12, true]);
    r.see([0, 1, 2, 3, 4, 5]); await tick(); same('two at a time, the first ones first', W.pics, ['A|/c|0', 'A|/c|1']); await W.pass(); same('the next when one is here', W.pics.at(-1), 'A|/c|2'); await W.all(); same('what is in sight, and nothing more', [W.pics.length, W.most, W.got], [6, 2, [0, 1, 2, 3, 4, 5]]);
    r.see([3, 4, 5, 6, 7, 8]); await tick(); same('further down', W.pics.slice(6), ['A|/c|6', 'A|/c|7']); r.see([9, 10, 11]); await tick(); same('one out of sight gives up its place', [W.stopped, W.pics.slice(8)], [['A|/c|6', 'A|/c|7'], ['A|/c|9', 'A|/c|10']]);
    r.close(); await tick(); same('closed, what was under way stops', [W.stopped.slice(2), W.open.size, r.loading], [['A|/c|9', 'A|/c|10'], 0, 0]); r.see([0]); await tick(5); same('and nothing more is asked', W.pics.length, 10);
    same('the reader is given the list once', [W.shelf.takeList('A', '/c')?.length, W.shelf.takeList('A', '/c')], [12, undefined]); same('and the pictures that came', [!!W.shelf.takePicture('A|/c|0#1'), W.shelf.takePicture('A|/c|0#1'), W.shelf.takePicture('A|/c|9#1')], [true, undefined, undefined]);
  }
  { // ---------- opened again, or the other release and back ----------
    const W = world(), r = W.make([at('A')]); r.start(); await tick(); r.see([0, 1]); await tick(); await W.all(); r.rest(); r.start(); r.see([0, 1, 2]); await tick(); same('back at a release: only what is new is asked', [W.lists.length, W.pics], [1, ['A|/c|0', 'A|/c|1', 'A|/c|2']]);
    await W.all(); r.close(); const r2 = W.make([at('A')]); r2.start(); await tick(); r2.see([0, 1, 2]); await tick(); same('opened again soon: nothing is asked twice', [W.lists.length, W.pics.length, W.got.slice(-3)], [1, 3, [0, 1, 2]]); r2.forget(1); r2.see([0, 1]); await tick(); same('a small picture let go is made again from what is held', [W.pics.length, W.got.at(-1)], [3, 1]);
    const H = world({ hang: ['A'] }), l = H.make([at('A'), at('B')]); l.start(); await tick(); l.close(); await tick(); same('closed while the list is on its way: it stops, nobody else is asked', [H.stopped, H.lists, l.state], [['list A'], ['A|/c'], 'idle']);
  }
  { // ---------- places that fail ----------
    let W = world({ bad: { A: 'gone' } }), r = W.make([at('A'), at('B')]); r.start(); await tick(); same('the same upload elsewhere', [W.lists, r.state, r.place.sourceId], [['A|/c', 'B|/c'], 'ready', 'B']);
    W = world({ bad: { A: 'needs-page', B: 'network' } }); r = W.make([at('A'), at('B')]); r.start(); await tick(); same('nobody gives it: what the reader can do something about is said first', [r.state, r.trouble.why, r.trouble.detail.sourceId, r.trouble.detail.url], ['failed', 'needs-page', 'A', 'https://A.example/']);
    W = world({ pages: { '/c': 0 } }); r = W.make([at('A')]); r.start(); await tick(); same('a list without pages', [r.state, r.trouble.why, r.trouble.detail.sourceId], ['failed', 'source', 'A']);
    W = world({ hang: ['A'], listWait: 30 }); r = W.make([at('A')]); r.start(); await tick(60); same('a list that never comes is given up', [r.state, r.trouble.why], ['failed', 'silent']);
    W = world(); r = W.make([at('A'), at('B')]); r.start(); await tick(); r.see([0, 1, 2, 3]); await tick(); await W.fail('source', 6); await tick(); same('not one picture comes from there: the next place', [r.place.sourceId, W.lists.at(-1)], ['B', 'B|/c']);
    W = world(); r = W.make([at('A')]); r.start(); await tick(); r.see([0, 1, 2]); await tick(); await W.pass(); await W.fail('expired'); await tick(); same('an address that grew old is asked for anew, once', [W.lists.length, W.lost], [2, []]); await W.all(); same('and the picture comes', [...W.got].sort(), [0, 1, 2]);
    W = world(); r = W.make([at('A')]); r.start(); await tick(); r.see([0, 1, 2]); await tick(); await W.pass(2); await W.fail('unreadable'); same('one page lost: it says so, the rest stands', [W.lost, r.trouble], [[2], undefined]); r.retry(2); await tick(); await W.all(); same('and it can be asked for again', W.got.at(-1), 2);
  }
  { // ---------- what came is no picture ----------
    let W = world(), r = W.make([at('A')]); r.start(); await tick(); r.see([0, 1, 2]); await tick(); await W.all(); r.bad(1); same('no picture: said of that page alone', [W.lost, r.pages[1].error.why, r.trouble], [[1], 'unreadable', undefined]); const n = W.pics.length; r.retry(1); await tick(); same('asked for again it is fetched, not taken from what was kept', [W.pics.length - n, W.pics.at(-1), W.anew], [1, 'A|/c|1', true]); await W.all();
    W = world(); r = W.make([at('A'), at('B')]); r.start(); await tick(); r.see([0, 1, 2]); await tick(); await W.all(); for (const i of [0, 1, 2]) r.bad(i); await tick(); same('none of them is a picture: the next place of the same upload', [r.place.sourceId, W.lists.at(-1), r.state], ['B', 'B|/c', 'ready']);
    W = world(); r = W.make([at('A')]); r.start(); await tick(); r.see([0, 1, 2]); await tick(); await W.pass(); await W.fail('limited'); r.retry(1); await tick(); same('one page asked for again while all is stopped: it goes on, it does not wait for ever', [r.trouble, W.open.size], [undefined, 2]);
    same('a chapter\'s page on its site: a part of an address too, and only a web address', [webAt('/read/2', 'https://a.example/x'), webAt('https://b.example/1', 'https://a.example/'), webAt('javascript:alert(1)', 'https://a.example/'), webAt('/read/2')], ['https://a.example/read/2', 'https://b.example/1', 'https://a.example/', '']);
  }
  { // ---------- what stops the rest ----------
    for (const why of ['limited', 'needs-page', 'offline', 'locked']) { const W = world(), r = W.make([at('A'), at('B')]); r.start(); await tick(); r.see([0, 1, 2, 3, 4, 5]); await tick(); await W.pass(); await W.fail(why); const n = W.pics.length; await tick(5); same(`${why}: nothing more is asked, here or elsewhere`, [r.trouble?.why, W.pics.length - n, W.open.size, W.lists.length], [why, 0, 0, 1]); r.again(); await tick(); same(`${why}: asked again by hand it goes on`, [r.trouble, W.open.size], [undefined, 2]); r.close(); }
    const W = world({ bad: { A: 'needs-page', B: 'gone' } }), r = W.make([at('B'), at('A')]); r.start(); await tick(); W.shelf.keepList('A', '/c', ['x#1', 'y#1']); r.again('A'); await tick(); same('after a check that place comes first, with the list it gave', [r.state, r.pages.length, r.place.sourceId, W.lists.length], ['ready', 2, 'A', 2]);
  }
  { // ---------- a chapter in parts, a file on the device ----------
    let W = world({ pages: { '/1': 6, '/2': 5 } }), r = W.make([at('A', '/1', '/2')]); r.start(); await tick(); r.see([0, 1]); await tick(); same('in parts: the second is not asked for before its time', [W.lists, r.pages.length, r.whole], [['A|/1'], 6, false]); r.see([2, 3, 4]); await tick(); same('and joins when the end is in sight', [W.lists.length, r.pages.length, r.whole], [2, 11, true]); r.see([6]); await tick(); same('its pages count on', W.pics.at(-1), 'A|/2|0'); r.close();
    W = world({ bad: { X: 'network' }, pages: { '/1': 4 } }); r = W.make([[...at('A', '/1'), ...at('X', '/2')]]); r.start(); await tick(); r.see([1, 2, 3]); await tick(); same('a part that does not come: the rest stands', [r.pages.length, r.tail?.why, r.trouble], [4, 'network', undefined]);
    W = world(); const read = []; r = W.make([at('A')], async () => ({ count: 3, read: async (i) => { read.push(i); return new Blob(['x']); } })); r.start(); await tick(); r.see([0, 1, 2]); await tick(5); same('a chapter on the device: nothing is asked of anybody', [W.lists.length, W.pics.length, read, W.got, r.onDevice, r.whole], [0, 0, [0, 1, 2], [0, 1, 2], true, true]);
    W = world(); r = W.make([at('A')], async () => { throw new Error('damaged'); }); r.start(); await tick(); same('a file that cannot be read: from where it came', [W.lists, r.onDevice, r.state], [['A|/c'], false, 'ready']); W = world(); r = W.make([], async () => null); r.start(); await tick(); same('and when nobody else has it', [r.state, r.trouble.why], ['failed', 'unreadable']);
  }
  { // ---------- the reader's own «Try again» ----------
    const got = [], c = new ChapterPages(1, { get: async (p) => { got.push(!!p.anew); if (got.length === 1) throw new PageError('network'); return new Blob(['x']); }, ahead: () => 'few' }, [[{ name: 'a' }]]), s = new RunSource(); s.set([c]);
    await s.pages[0].blob().catch(() => 0); s.retry(0); const u = await s.url(0); same('lost on the way and back by itself: as it is always asked for', got, [false, false]); s.retry(0); await tick(); same('one that is here is not asked for again', got.length, 2);
    s.anew(0); s.retry(0); const v = await s.url(0); same('here, but no picture, and he asks again: from its site, past what was kept of it', [got, u === v, s.liveUrls()], [[false, false, true], false, 1]); s.dispose();
  }
  { // ---------- how much is held ----------
    const s = new Shelf(1000, 100); for (let i = 0; i < 5; i++) s.keepPicture(`p${i}`, new Blob(['x'.repeat(30)])); same('no more than its limit, the oldest let go', [s.bytes, !!s.picture('p1'), !!s.picture('p4')], [90, false, true]); const q = new Shelf(20); q.keepList('A', '/c', ['1']); q.keepPicture('p', new Blob(['x'])); await tick(40); same('and not for long', [q.list('A', '/c'), q.picture('p'), q.bytes], [undefined, undefined, 0]);
  }
  console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
