// node tests/pcwork.cjs: the computer's own things, their rules alone — what the command box finds and in what order
// (src/ui/cmdIndex.ts: by kind, the best first, a typo, other words, what was used last, a link), the areas a drag over
// the window offers (src/ui/dropAreas.ts), the page's keys on «?» (src/ui/keyHints.ts), and that every tool of the
// player has exactly one group in the Tools sheet (src/player/toolGroups.ts).
const esbuild = require('esbuild'); const path = require('node:path'); const fs = require('node:fs');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
// (Only what is loaded at once: the parts asked for later — the player, the sheets — stay out.)
const lazyOut = { name: 'lazy-out', setup: (b) => b.onResolve({ filter: /.*/ }, (a) => (a.kind === 'dynamic-import' ? { path: a.path, external: true } : null)) };
const load = async (f) => { const o = await esbuild.build({ entryPoints: [path.join(__dirname, '..', f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'error', plugins: [lazyOut], loader: { '.css': 'text' } }); const m = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports, require); return m.exports; };
const store = new Map(); global.window = global; global.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
global.document = { baseURI: 'http://x/', documentElement: { classList: { contains: () => true, add: () => {}, toggle: () => {} }, dataset: {}, style: {} }, addEventListener: () => {} }; global.location = { hash: '#/', href: 'http://x/' }; global.addEventListener = () => {};
(async () => {
// ---- the command box
const C = await load('src/ui/cmdIndex.ts'); const run = () => {};
const I = (id, kind, label, x = {}) => ({ id, kind, icon: 'x', label, run, ...x });
const items = [I('p:dl', 'place', 'Downloads'), I('p:anime', 'place', 'Anime'), I('p:set', 'place', 'Settings'), I('t:1', 'title', 'Glass Harbour'), I('t:2', 'title', 'Harbor of Small Lights', { words: 'Minato no Akari' }),
  I('a:pause', 'action', 'Pause all'), I('a:dark', 'action', 'Dark look', { words: 'theme appearance' }), I('s:1', 'setting', 'Download folder'), I('s:2', 'setting', 'Subtitle font'), I('s:3', 'setting', 'Go to place 1–9 of the menu'), I('d:1', 'download', '[Kumo] Glass Harbour - 03 (1080p) [B6A1C0D2].mkv')];
const flat = (g) => g.flatMap((x) => x.items.map((y) => y.id));
let r = C.rankCommands(items, '', ['t:1', 'gone']);
ok('nothing typed: the last ones used, then the places and the actions', r.map((x) => x.kind).join() === 'recent,place,action' && r[0].items[0].id === 't:1' && r[0].items.length === 1, r.map((x) => x.kind));
ok('nothing is listed twice', new Set(flat(r)).size === flat(r).length);
r = C.rankCommands(items, 'glass'); ok('a title, and the download with its name', flat(r).join() === 't:1,d:1' || flat(r).sort().join() === 'd:1,t:1', flat(r));
r = C.rankCommands(items, 'akari'); ok('found by another of its names', flat(r)[0] === 't:2', flat(r));
r = C.rankCommands(items, 'theme'); ok('an action by another word', flat(r)[0] === 'a:dark', flat(r));
r = C.rankCommands(items, 'downlods'); ok('a typo still finds it', flat(r).includes('p:dl'), flat(r));
r = C.rankCommands(items, 'downloads'); ok('the exact name leads', flat(r)[0] === 'p:dl', flat(r));
ok('three letters find no setting by its scattered letters', !flat(C.rankCommands(items, 'gla')).includes('s:3'), flat(C.rankCommands(items, 'gla')));
ok('nothing found: an empty list', C.rankCommands(items, 'zzqq').length === 0);
ok('a release name is not found by scattered letters', !flat(C.rankCommands(items, 'kgh')).includes('d:1'));
const ar = [I('p:1', 'place', 'الإعدادات'), I('p:2', 'place', 'التنزيلات')]; ok('Arabic: without the hamza as with it', flat(C.rankCommands(ar, 'الاعدادات'))[0] === 'p:1');
ok('the last used first, each once, eight kept', C.remembered(['a', 'b'], 'b').join() === 'b,a' && C.remembered([...'abcdefgh'], 'z').length === 8);
// (A library of a thousand with every name each has: a long query once took minutes.)
const vocab = 'sword art of the quiet moonlight harbor hero academy reincarnated slime princess knight dungeon season second movie special'.split(' '); let sd = 7; const say = (n) => Array.from({ length: n }, () => vocab[(sd = (sd * 1103515245 + 12345) & 0x7fffffff) % vocab.length]).join(' ');
const big = Array.from({ length: 1000 }, (_, i) => I(`b:${i}`, 'title', say(6), { words: say(40) })); const t0 = Date.now(); for (const q of ['reincarnated sl', 'moonligth harbr', 'hro acdmy']) C.rankCommands(big, q);
ok('a thousand titles, long queries: seconds at the very most', Date.now() - t0 < 15000, Date.now() - t0);
r = C.rankCommands([I('t:1', 'title', 'Attack on Titan')], 'aot'); ok('a title by its initials', flat(r)[0] === 't:1');
ok('a link, a magnet and a hash are; a title is not', ['magnet:?xt=urn:btih:abc', 'https://files.example/a.zip', 'a'.repeat(40)].every(C.looksLikeLink) && !C.looksLikeLink('glass harbour') && !C.looksLikeLink('https://'));
// ---- the areas of a drag
const D = await load('src/ui/dropAreas.ts'); const file = (type) => ({ kind: 'file', type }); const A = (its, player = true) => D.areasFor(its, { player }).join();
ok('a video: play or capture, not download', A([file('video/mp4')]) === 'play,capture', A([file('video/mp4')]));
ok('a sound file: play', A([file('audio/flac')]) === 'play');
ok('a file with no type (an .mkv): all three', A([file('')]) === 'download,play,capture');
ok('a torrent: download or play', A([file('application/x-bittorrent')]) === 'download,play');
ok('a link: download or play', A([{ kind: 'string', type: 'text/uri-list' }]) === 'download,play');
ok('without the player only the download', A([file('')], false) === 'download' && A([{ kind: 'string', type: 'text/plain' }], false) === 'download');
{ const P = [I('place:tv', 'place', 'TV'), I('place:tv/schedule', 'place', 'Schedule', { inner: true, words: 'TV Schedule' })];
  ok('a page inside a place: found when looked for, not listed before', flat(C.rankCommands(P, '')).join() === 'place:tv' && flat(C.rankCommands(P, 'schedule'))[0] === 'place:tv/schedule'); }
// ---- a drag nobody takes: refused, or the window would open the file in the app's place
{ const Z = await load('src/ui/dropzone.ts'); const on = {}; const was = global.addEventListener; global.addEventListener = (n, f) => { (on[n] ??= []).push(f); }; const sheet = { open: true }; global.document.querySelector = () => (sheet.open ? {} : null); Z.startDropAndKeys(); global.addEventListener = was;
  const send = (n, types, field, taken) => { const e = { type: n, defaultPrevented: !!taken, dataTransfer: { types, items: [], files: [], getData: () => '', dropEffect: 'move' }, target: { closest: () => field ?? null }, preventDefault() { this.defaultPrevented = true; } }; for (const f of on[n]) f(e); return e; };
  const o = send('dragover', ['Files']); ok('a file over a sheet: refused', o.defaultPrevented && o.dataTransfer.dropEffect === 'none', o.dataTransfer.dropEffect);
  ok('let go there: the window does not open it', send('drop', ['Files']).defaultPrevented && send('drop', ['text/uri-list']).defaultPrevented);
  ok('a field takes text, a file field its file', !send('dragover', ['text/plain', 'text/uri-list'], { type: 'text' }).defaultPrevented && !send('dragover', ['Files'], { type: 'file' }).defaultPrevented && send('dragover', ['Files'], { type: 'text' }).defaultPrevented);
  ok('what a page takes itself is left to it', send('dragover', ['Files'], null, true).dataTransfer.dropEffect === 'move');
  send('dragstart', []); ok('a drag begun in the page is the page\'s', !send('dragover', ['text/uri-list']).defaultPrevented); }
// ---- a place moved in the sidebar
{ const R = await load('src/ui/railMenu.ts'); ok('a place moved up steps over the one shown before it; a hidden one keeps its place', R.railOrder(['a', 'x', 'b', 'c'], ['a', 'b', 'c'], 'b', -1).join() === 'b,x,a,c' && R.railOrder(['a', 'b'], ['a', 'b'], 'a', -1).join() === 'a,b');
}
// ---- the page's keys on «?»
try { const K = await load('src/ui/keyHints.ts'); const all = ['downloads', 'files', 'anime'].map((s) => K.pageKeys(s));
  ok('each page lists its keys, each with a name', all.every((l) => l.length >= 5 && l.every(([a, ...k]) => a && k.length)));
  ok('no key twice on a page', all.every((l) => { const k = l.flatMap((x) => x.slice(1)); return new Set(k).size === k.length; }), all.map((l) => l.flatMap((x) => x.slice(1))));
} catch (e) { ok('keyHints loads', false, String(e.message).slice(0, 200)); }
// ---- the Tools sheet's groups
const G = await load('src/player/toolGroups.ts'); const src = fs.readFileSync(path.join(__dirname, '../src/player/controls.ts'), 'utf8');
const body = src.slice(src.indexOf('export function toolControls('), src.indexOf('\n}\n', src.indexOf('export function toolControls('))); const ids = [...new Set([...body.matchAll(/\{ id: '([A-Za-z]+)', icon/g)].map((m) => m[1]))];
const grouped = G.TOOL_GROUPS.flatMap(([, x]) => x);
ok(`every tool (${ids.length}) has a group`, ids.length > 25 && ids.every((x) => grouped.includes(x)), ids.filter((x) => !grouped.includes(x)));
ok('and only one; none names a tool that is gone', new Set(grouped).size === grouped.length && grouped.every((x) => ids.includes(x)), grouped.filter((x) => !ids.includes(x)));
ok('a new tool without a group is still shown, last', G.groupTools([{ id: 'speed' }, { id: 'newone' }]).pop()[1].some((x) => x.id === 'newone'));
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
