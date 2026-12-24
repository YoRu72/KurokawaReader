// Files' last listings (src/views/filesListCache.ts), the folder sizes laid in from the index (src/views/filesSize.ts) and
// the index's door (src/views/filesIndex.ts), on their own: what is kept and what goes first, an answer laid over what is
// shown (an unchanged item keeps its object), a very big folder in parts, provisional numbers told apart, an index closed
// meanwhile opened once more, one switched off asked nothing.
// Run: node tests/fileslistcache.cjs
const path = require('node:path'); const esbuild = require('esbuild');
let fails = 0; const ok = (what, cond, x) => { console.log((cond ? 'ok   ' : 'FAIL ') + what + (cond || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!cond) fails++; };
const load = (f) => { const r = esbuild.buildSync({ entryPoints: [path.join(__dirname, '..', 'src', 'views', f)], bundle: true, write: false, format: 'cjs', platform: 'neutral', logLevel: 'error' }); const m = { exports: {} }; new Function('module', 'exports', 'window', 'localStorage', r.outputFiles[0].text)(m, m.exports, globalThis.window, globalThis.localStorage); return m.exports; };
const store = new Map(); globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, String(v)), removeItem: (k) => void store.delete(k) };
globalThis.window = {};
const E = (name, o = {}) => ({ name, path: `/s/${name}`, dir: false, size: 1, mtime: 10, ext: 'txt', ...o });

(async () => {
  const L = load('filesListCache.ts');
  { const c = new L.Listings(3, 10); c.put('a', [E('1')]); c.put('b', [E('1')]); c.put('c', [E('1')]); c.get('a'); c.put('d', [E('1')]);
    ok('three places kept: the one looked at longest ago goes', !!c.get('a') && !c.get('b') && !!c.get('c') && !!c.get('d'));
    c.put('big', Array.from({ length: 30 }, (_, i) => E(String(i)))); ok('more rows than there is room for: the others go, the one just seen stays', c.size === 1 && c.get('big').length === 30);
    c.put('big', [E('1')]); c.put('x', [E('2')]); ok('a place kept anew counts once', c.size === 2); }
  { const a = E('a', { count: undefined }), d = E('dir', { dir: true, size: 0, ext: undefined, count: 4 }), b = E('b'); const shown = [a, d, b];
    const now = [E('new'), E('dir', { dir: true, size: 0, ext: undefined }), E('a', { size: 2 }), ];
    const m = L.mergeRows(shown, now);
    ok('new, gone and changed told apart', m.added.join() === '/s/new' && m.gone.join() === '/s/b' && m.changed.join() === '/s/a', m);
    ok('an item that is the same keeps its own object, and its count', m.rows[1] === d && m.rows[1].count === 4 && m.rows[2] === now[2]);
    ok('the same answer again changes nothing', (() => { const r = L.mergeRows(shown, shown.map((e) => ({ ...e, count: undefined }))); return !r.added.length && !r.gone.length && !r.changed.length && L.sameOrder(shown, r.rows) && r.rows.every((e, i) => e === shown[i]); })());
    ok('a folder\'s own «size» is no change; its date is', L.sameRow(d, { ...d, size: 4096 }) && !L.sameRow(d, { ...d, mtime: 11 })); }
  { const all = Array.from({ length: 45 }, (_, i) => E(String(i))); const asks = []; const seen = [];
    const ask = async (skip) => { asks.push(skip); const part = all.slice(skip, skip + 20); return { exists: true, entries: part, truncated: skip + 20 < all.length, next: skip + part.length }; };
    const r = await L.inParts(ask, (rows) => { seen.push(rows.length); return true; }); ok('a big folder in parts, whole at the end', r.entries.length === 45 && !r.truncated && asks.join() === '0,20,40' && seen.join() === '20,40', { asks, seen });
    const s = await L.inParts(ask, () => false); ok('left meanwhile: no further part asked', s.entries.length === 20 && s.truncated === true && asks.length === 4);
    const o = await L.inParts(async () => ({ exists: true, entries: all.slice(0, 20), truncated: true }), () => true); ok('an app that knows no parts: the first ones, once', o.entries.length === 20 && o.truncated === true);
    const m = await L.inParts(ask, () => true, 30); ok('never more than the page can hold', m.entries.length === 40 && m.truncated === true); }
  { const S = load('filesSize.ts'); const D = (n) => E(n, { dir: true, mtime: 5 }); const rows = [D('a'), D('b'), D('constructor'), E('f')];
    ok('nothing known at first', S.sizeOf('/s/a', 5) === null);
    ok('the index\'s numbers laid in; only folders with one answer', S.putIndexed(rows, { a: [100, 2, 1], f: [9, 1, 0] }, false).join() === '/s/a' && S.sizeOf('/s/a', 5).bytes === 100 && S.sizeOf('/s/a', 5).about === true && S.sizeOf('/s/constructor', 5) === null);
    ok('the same again: nothing to draw; made sure: drawn', S.putIndexed(rows, { a: [100, 2, 1] }, false).length === 0 && S.putIndexed(rows, { a: [100, 2, 1] }, true).join() === '/s/a' && !S.sizeOf('/s/a', 5).about);
    const run = S.calcSize('/s/a', 5, async () => [E('x', { size: 7 })]); await run.done; ok('counted by hand meanwhile: that number', S.sizeOf('/s/a', 5).bytes === 7);
    S.putIndexed(rows, { a: [8, 1, 0] }, true); ok('… until the index is asked again', S.sizeOf('/s/a', 5).bytes === 8);
    S.dropIndexed(); ok('the index off: what was counted by hand', S.sizeOf('/s/a', 5).bytes === 7 && S.sizeOf('/s/a', 6) === null); }
  const door = (answers) => { const asked = []; globalThis.window = { Capacitor: { Plugins: { KurokawaTools: { filesIndex: async (o) => { asked.push(o.what); const a = answers(o, asked); return { text: typeof a === 'string' ? a : JSON.stringify(a) }; } } } } }; return { I: load('filesIndex.ts'), asked }; };
  { const { I, asked } = door((o) => (o.what === 'open' ? { off: 'switch' } : { known: true, sizes: {} })); ok('switched off: no question asked', (await I.folderSizes('/s')) === null && (await I.folderSizes('/s')) === null && asked.join() === 'open', asked); }
  { let open = 0; const { I, asked } = door((o) => (o.what === 'open' ? (open++, { open: true }) : open < 2 ? { open: false } : { known: true, sure: true, total: { size: 1, files: 1, folders: 0 }, sizes: { a: [1, 1, 0] } }));
    const r = await I.folderSizes('/s'); ok('closed meanwhile: opened once more and asked again', r?.sizes.a[0] === 1 && asked.join() === 'open,sizes,open,sizes', asked); }
  { const { I } = door((o) => (o.what === 'open' ? { open: true } : o.what === 'status' ? { open: true, busy: true } : { known: false })); const r = await I.folderSizes('/new'); ok('a place not reached yet: asked again later', r?.sure === false && !Object.keys(r.sizes).length); }
  { const { I } = door((o) => (o.what === 'open' ? { open: true } : o.what === 'status' ? { open: true, busy: false } : { known: false })); ok('a place it leaves out: no numbers', (await I.folderSizes('/s/Android/data')) === null); }
  { const { I } = door(() => 'not json'); ok('an odd answer: as if there were none', (await I.folderSizes('/s')) === null); }
  globalThis.window = {}; ok('no index at all', (await load('filesIndex.ts').openIndex()) === null);
  console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
