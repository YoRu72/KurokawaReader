// node tests/videofollow.cjs: followed channels and playlists (src/video/follow.ts, the real file; the look, the engine and the
// storage are stand-ins): the first look that answers only takes note — asked for by hand or not, after a failed one or not —;
// what is above «at most per look» and what could not be added waits; a channel's parts (Videos, Shorts, Live) are lists of their
// own; more than 500 videos never bring an old one; a follow kept by an earlier version heals without fetching the past; a follow
// added, removed or changed while a look runs stays so; a look that fails is not asked again at once.
const esbuild = require('esbuild'); const path = require('node:path'); const fs = require('node:fs');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
const ROOT = path.join(__dirname, '..'); const G = globalThis; const store = {}; let full = false;
G.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { if (full) throw new Error('QuotaExceededError'); store[k] = v; } };
G.kt = { added: [], refuse: null, ask: null, asked: [], forgot: 0 };
const STUBS = {
  '../settings': 'export const getSettings=()=>({downloadDir:"/d"});export const updateSettings=()=>{}',
  '../engine': 'export const getEngine=()=>({add:async(o)=>{ if(globalThis.kt.refuse&&globalThis.kt.refuse(o.source.url)) throw new Error("refused"); globalThis.kt.added.push(o.source.url) }})',
  '../i18n': 'export const t=(x)=>x', '../ui/dom': 'export const toast=()=>{}', '../views/addVideo': 'export const preferredFormat=()=>({})',
  './ytdlp': 'export const pageInfo=async(u,p,o)=>{globalThis.kt.asked.push([u,o]);return globalThis.kt.ask(u,o)};export const forgetPageInfo=()=>{globalThis.kt.forgot++};export const videoEnabled=()=>true',
};
const load = (entry) => { const out = esbuild.buildSync({ entryPoints: [path.join(ROOT, entry)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'error', alias: {} }); const m = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require); return m.exports; };
(async () => {
  const built = await esbuild.build({ entryPoints: [path.join(ROOT, 'src/video/follow.ts')], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'error', plugins: [{ name: 's', setup(b) { b.onResolve({ filter: /^\./ }, (a) => (STUBS[a.path] ? { path: a.path, namespace: 's' } : undefined)); b.onLoad({ filter: /.*/, namespace: 's' }, (a) => ({ contents: STUBS[a.path], loader: 'js' })); } }] });
  const mod = { exports: {} }; new Function('module', 'exports', built.outputFiles[0].text)(mod, mod.exports); const m = mod.exports; const kt = G.kt;
  const v = (n, tab) => ({ id: `v${tab ?? ''}${n}`, url: `u${tab ?? ''}${n}`, title: `T${n}`, ...(tab ? { tab } : {}) });
  const list = (n, o = {}) => ({ kind: 'playlist', title: 'c', entries: Array.from({ length: n }, (_, i) => v(n - i)), ...o });
  const answer = (x) => { kt.ask = async () => (x instanceof Error ? Promise.reject(x) : typeof x === 'function' ? x() : x); };
  const add = (o) => { const f = { ...m.newFollow(o.url ?? 'https://x.test/list'), ...o }; m.addFollow ? m.addFollow(f) : m.saveFollows([...m.follows(), f]); return f; };
  const look = async (f, x, force) => { answer(x); kt.added.length = 0; const n = await m.check(f, force); return { n, added: [...kt.added], f: m.follows().find((y) => y.id === f.id) }; };
  const clean = () => { for (const k of Object.keys(store)) delete store[k]; kt.refuse = null; kt.asked.length = 0; };

  // More new ones than «at most»: the rest waits, nothing is lost, nothing comes twice.
  { clean(); const f = add({ auto: true, max: 5 }); let r = await look(f, list(10)); ok('the first look only takes note', r.added.length === 0 && r.f.newCount === 0, r);
    r = await look(f, list(20)); ok('10 new with «at most 5»: five are added, five wait', r.added.length === 5 && r.f.newCount === 5, [r.added, r.f.newCount]); const first = r.added;
    r = await look(f, list(20)); ok('…the other five at the next look, though nothing is newer', r.added.length === 5 && r.f.newCount === 0 && r.added.every((x) => !first.includes(x)), [r.added, r.f.newCount]);
    r = await look(f, list(20)); ok('…then nothing more', r.added.length === 0 && r.f.newCount === 0, r.added); }
  // An add that failed stays; it does not hold up the others.
  { clean(); const f = add({ auto: true, max: 2 }); await look(f, list(3)); kt.refuse = (u) => u === 'u6'; let r = await look(f, list(6)); ok('one of three new ones could not be added: it waits, and why is said', r.added.join() === 'u5' && r.f.newCount === 2 && /refused/.test(r.f.error ?? ''), [r.added, r.f]);
    kt.refuse = null; r = await look(f, list(6)); ok('…tried again at the next look, with the one behind it', r.added.sort().join() === 'u4,u6' && r.f.newCount === 0 && !r.f.error, [r.added, r.f]); }
  // The first look by hand, and a first look that failed.
  { clean(); const f = add({ auto: true }); let r = await look(f, list(50), true); ok('«Look now» as the first look: nothing from before the follow', r.added.length === 0, r.added);
    const g = add({ auto: true, url: 'https://x.test/other' }); r = await look(g, new Error('timed out')); ok('a look that failed is said', /timed out/.test(r.f.error) && !r.f.lastAt, r.f);
    r = await look(g, list(50), true); ok('…and the first that answers, asked for by hand, takes nothing old', r.added.length === 0 && !r.f.error, r.added); r = await look(g, list(51), true); ok('…the next new one is taken', r.added.join() === 'u51', r.added);
    ok('asked for by hand: not the kept answer of ten minutes ago', kt.forgot >= 3, kt.forgot); }
  { clean(); const f = add({ auto: true }); let r = await look(f, list(0)); r = await look(f, list(40)); ok('an empty first answer is no first look: the next one only takes note', r.added.length === 0, r.added); r = await look(f, list(41)); ok('…and the one after finds the new video', r.added.join() === 'u41', r.added); }
  // More than 500 videos, kept by this version and by the one before (its first 500 ids).
  { clean(); const f = add({ auto: true }); await look(f, list(700)); let r = await look(f, list(700)); ok('700 videos, nothing new: nothing is added', r.added.length === 0 && r.f.newCount === 0, r.added); r = await look(f, list(702)); ok('…two new: those two', r.added.sort().join() === 'u701,u702', r.added);
    clean(); const old = add({ auto: true, url: 'https://x.test/kept', seen: list(700).entries.map((e) => e.id).slice(0, 500), lastAt: Date.now() - 1e8 }); r = await look(old, list(701)); ok('kept by an earlier version with 500 of 700: only what is newer', r.added.join() === 'u701' && r.f.newCount === 0, [r.added, r.f.newCount]);
    r = await look(old, list(701)); ok('…and none of the 200 old ones afterwards', r.added.length === 0, r.added); }
  { clean(); const f = add({ auto: true, url: 'https://www.youtube.com/@big/videos' }); await look(f, { ...list(200), more: true }); ok('a YouTube channel is asked for its newest only, not for all of its thousands', kt.asked[0][1]?.first === 200, kt.asked[0]);
    const cut = (from, n) => ({ kind: 'playlist', title: 'c', more: true, entries: Array.from({ length: n }, (_, i) => v(from - i)) });
    await look(f, cut(1000, 200)); let r = await look(f, { ...cut(1000, 199), entries: [...cut(1000, 199).entries.filter((e) => e.id !== 'v900'), v(800), v(799)] }); ok('one of them taken down: the older ones that move up into the window are not new', r.added.length === 0, r.added); }
  // A list whose new ones come last (a playlist).
  { clean(); const f = add({ auto: true }); const up = (n) => ({ kind: 'playlist', title: 'p', entries: Array.from({ length: n }, (_, i) => v(i + 1)) }); await look(f, up(10)); const r = await look(f, up(12)); ok('a playlist that grows at its end: the new ones there are found', r.added.sort().join() === 'u11,u12', r.added); }
  // A channel's parts, from yt-dlp's own answer (nested lists), through the real normalise.
  { clean(); const Y = load('src/video/ytdlp.ts'); const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'video-channel.json'), 'utf8')); const page = (extra = []) => { const j = JSON.parse(JSON.stringify(raw)); for (const [k, id] of extra) j.entries[k].entries.unshift({ _type: 'url', id, url: `https://www.youtube.com/watch?v=${id}`, title: id }); return Y.normalise(j); };
    const p = page(); ok('a channel read as its videos, not as «three videos» with the channel\'s id', p.kind === 'playlist' && p.entries.map((e) => e.id).join() === 'a1,a2,s1', p.entries); ok('…each with its part and its place there', p.entries.map((e) => `${e.tab}${e.n}`).join() === 'videos1,videos2,shorts1' && p.tabs.map((x) => `${x.key}:${x.count}`).join() === 'videos:2,shorts:1', p);
    const f = add({ auto: true, url: 'https://www.youtube.com/@chan' }); let r = await look(f, p); ok('the first look takes nothing', r.added.length === 0, r.added); r = await look(f, page([[1, 's2']])); ok('a new Short is found', r.added.join() === 'https://www.youtube.com/watch?v=s2', r.added);
    const old = add({ auto: true, url: 'https://www.youtube.com/@chan/', seen: ['UCabc', 'UCabc'], lastAt: Date.now() - 1e8 }); r = await look(old, page()); ok('kept by an earlier version (the channel\'s own id): heals, and nothing old comes', r.added.length === 0 && r.f.seen.includes('a1'), [r.added, r.f.seen]); r = await look(old, page([[0, 'a3']])); ok('…then finds what is new', r.added.join() === 'https://www.youtube.com/watch?v=a3', r.added);
    const one = { ...raw, entries: [raw.entries[0]] }; const g = add({ auto: true, url: 'https://www.youtube.com/@late' }); await look(g, Y.normalise(one)); r = await look(g, page()); ok('a part that appears later (the first Shorts of a channel, read for the first time) is only noted', r.added.length === 0 && r.f.seeded.includes('shorts'), [r.added, r.f.seeded]); }
  // What happens to the list while a look runs.
  { clean(); let go; const slow = () => new Promise((res) => { go = () => res(list(3)); }); const A = add({ url: 'https://x.test/A' }); answer(slow); const p = m.check(A); await new Promise((r) => setTimeout(r, 5)); ok('shown as being looked at', m.follows()[0].checking === true); ok('…which is not kept: closing the app in the middle leaves no follow «checking» for ever', !/"checking":true/.test(store['kt.follows']), store['kt.follows']);
    add({ url: 'https://x.test/B' }); m.setFollow(A.id, { every: 12, title: 'Mine' }); go(); await p; const now = m.follows(); ok('a follow added meanwhile is still there', now.map((f) => f.url).join() === 'https://x.test/A,https://x.test/B', now.map((f) => f.url)); ok('a change made meanwhile is kept, and what the look found too', now[0].every === 12 && now[0].title === 'Mine' && now[0].seen.length === 3, now[0]);
    answer(slow); const p2 = m.check(A); await new Promise((r) => setTimeout(r, 5)); m.unfollow(A.id); go(); await p2; ok('one removed meanwhile does not come back', m.follows().map((f) => f.url).join() === 'https://x.test/B', m.follows());
    const C = add({ url: 'https://x.test/C', auto: true }); answer(slow); const p3 = m.check(C); await new Promise((r) => setTimeout(r, 5)); m.setFollow(C.id, { url: 'https://x.test/D' }); go(); await p3; const d = m.follows().find((f) => f.id === C.id); ok('pointed at another page meanwhile: the first page\'s videos are not noted for it', d.url === 'https://x.test/D' && d.seen.length === 0 && !d.lastAt, d); }
  // The storage is full: nothing is added behind a list that cannot be kept.
  { clean(); const f = add({ auto: true }); await look(f, list(3)); full = true; const r = await look(f, list(5)); full = false; ok('the list cannot be kept: nothing is added (it would be again at every look)', r.added.length === 0, r.added); }
  // When a follow is looked at next.
  { const H = 3600e3; const now = 1e12; ok('looked at every so many hours', m.dueAt({ every: 6, lastAt: now }, now) === now + 6 * H); ok('one that failed: in half an hour, not at once and for ever', m.dueAt({ every: 6, lastAt: now - 9 * H, triedAt: now }, now) === now + H / 2 && m.dueAt({ every: 6, triedAt: now }, now) === now + H / 2); }
  { clean(); const f = add({ auto: true, max: 5 }); await look(f, list(4)); const at = m.follows().findIndex((x) => x.id === f.id); const was = m.follows()[at]; m.unfollow(f.id); add({ url: 'https://x.test/new' }); m.refollow(was, at); ok('undo of «unfollow» puts it back with what it knew, and keeps what was added since', m.follows().map((x) => x.url).join() === 'https://x.test/list,https://x.test/new' && m.follows()[0].seen.length === 4, m.follows()); }
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
