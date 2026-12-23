// node tests/mangacoverset.cjs: one set of covers out of everybody's (manga/coverSet.ts), on what MangaDex and MangaBaka
// answered for three works: the same picture once, volumes in order, languages counted, 18+ pictures left out, an
// extension's and AniList's one picture, what is kept for a week, one asker failing, the chosen cover.
const esbuild = require('esbuild'); const path = require('node:path'); const F = require('./helpers/coversFake.cjs');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); if (!c) fails++; };
// (The page's stores and its request, as this test wants them; everything asked is counted.)
const meta = new Map(); const files = new Map(); const asked = []; let down = () => false; let alCover = null;
const stub = { name: 'stub', setup(b) {
  b.onResolve({ filter: /^(\.\.\/(db|anilist)|\.\/(mangadex|mangabaka))$/ }, (a) => ({ path: a.path, namespace: 'stub' }));
  b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: { '../db': 'export const db = globalThis.__db;', '../anilist': 'export const gql = (...a) => globalThis.__gql(...a);', './mangadex': 'export const mdCovers = (...a) => globalThis.__md(...a);', './mangabaka': 'export const mbImages = (...a) => globalThis.__mb(...a); export const mbOf = (...a) => globalThis.__mbOf(...a);' }[a.path] }));
} };
globalThis.__db = { getMeta: async (k) => (meta.has(k) ? structuredClone(meta.get(k)) : undefined), setMeta: async (k, v) => { meta.set(k, structuredClone(v)); }, getFile: async (k) => files.get(k), putFile: async (k, v) => { files.set(k, v); } };
const by = (f) => Object.keys(F.DATA).find((k) => f(F.DATA[k])); const hear = (what) => { asked.push(what); if (down(what)) throw new Error('offline'); };
globalThis.__md = async (ids) => { hear(`mangadex ${ids.join()}`); const k = by((d) => ids.includes(d.md)); return k ? F.mdRows(k) : []; };
globalThis.__mb = async (id) => { hear(`mangabaka ${id}`); const k = by((d) => d.mb === id); return k ? F.mbRows(k) : []; };
globalThis.__mbOf = async (w) => { hear(`mangabaka of ${w.ids.al}`); const k = by((d) => d.al === w.ids.al); return k ? { ids: { mb: F.DATA[k].mb } } : null; };
globalThis.__gql = async (q, v, auth) => { asked.push(`al:${v.id}:${auth}`); if (down('al')) throw new Error('offline'); return { Media: { coverImage: { extraLarge: alCover } } }; };
const store = new Map(); globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
(async () => {
  const out = await esbuild.build({ entryPoints: [path.join(__dirname, '../src/manga/coverSet.ts')], bundle: true, write: false, format: 'cjs', platform: 'node', plugins: [stub] });
  const m = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require); const S = m.exports;
  const both = (k) => [...S.fromMangaDex(F.mdRows(k)), ...S.fromMangaBaka(F.mbRows(k))];
  const fr = S.coverSet(both('fr'), { langs: ['ar', 'en', 'ja'] }); const vols = fr.covers.filter((c) => c.kind === 'volume');
  const spot = (c) => `${c.volume}|${c.lang}`; const spots = new Set(vols.map(spot));
  ok('Frieren: more covers than either catalogue has alone', vols.length > 76 && vols.length < 76 + 120, vols.length);
  ok('Frieren: a cover only MangaBaka has and one only MangaDex has are both there', vols.some((c) => c.all.join() === 'mb') && vols.some((c) => c.all.join() === 'md'));
  ok('Frieren: the same picture of both is one, with the size and hash of MangaBaka', vols.filter((c) => c.all.includes('md') && c.all.includes('mb')).length > 50 && vols.filter((c) => c.all.length === 2).every((c) => c.hash && c.w > 0 && c.full.includes('mangadex') && c.ids.length === 2));
  const ns = vols.map((c) => S.volumeOrder(c.volume)); ok('volumes in order, a half one between its neighbours', ns.every((n, i) => !i || ns[i - 1] <= n) && spots.has('1.1|it') && ns.indexOf(1.1) > ns.lastIndexOf(1) && ns.indexOf(1.1) < ns.indexOf(2), ns.slice(0, 20));
  ok('inside a volume: the languages asked for first', vols.filter((c) => c.volume === '1').slice(0, 3).map((c) => c.lang).join() === 'ar,en,ja', vols.filter((c) => c.volume === '1').map((c) => c.lang));
  const L = S.languages(vols, ['ar', 'en', 'ja']); ok('languages counted; those asked for first, then the ones with most', L.slice(0, 3).map((l) => l.lang).join() === 'ar,en,ja' && L[0].n === 10 && L.reduce((a, l) => a + l.n, 0) === vols.length && L.slice(3).every((l, i, a) => !i || a[i - 1].n >= l.n), L);
  ok('«pt» without a country joins «pt-BR»; Spain and Latin America stay two', (() => { const a = both('fr').find((r) => r.lang === 'pt'); const x = S.coverSet([{ ...a, lang: 'pt-BR', hash: undefined, from: 'md' }, a]); return x.covers.length === 1 && x.covers[0].lang === 'pt-BR'; })() && L.some((l) => l.lang === 'es') && L.some((l) => l.lang === 'es-419'), L.map((l) => l.lang));
  ok('volumes: one part each', S.byVolume(vols).every((p, i, a) => !i || p.volume !== a[i - 1].volume) && S.byVolume(vols)[0].volume === '1');
  ok('ids stay the same whatever came first', new Set(fr.covers.map((c) => c.id)).size === fr.covers.length && S.coverSet(S.fromMangaBaka(F.mbRows('fr'))).covers.every((b) => fr.covers.some((c) => c.ids.includes(b.id))));

  ok('covers put in by the number of a volume’s first chapter (1, 9, 18, 28…) stand with their volume', vols.filter((c) => c.lang === 'ar').map((c) => c.volume).join() === '1,2,3,4,5,6,7,8,9,10' && !fr.kinds.some((k) => k.kind === 'chapter'), fr.kinds);
  const own = F.mbRows('op').filter((r) => r.type === 'volume_back').slice(0, 14).map((r) => ({ ...r, type: 'chapter' })); const ch = S.coverSet(S.fromMangaBaka([...F.mbRows('op').filter((r) => r.type === 'volume'), ...own]));
  ok('a chapter’s own picture stays a chapter’s', ch.kinds.find((k) => k.kind === 'chapter')?.n === 14, ch.kinds);

  const op = S.coverSet(both('op')); ok('One Piece: 250 and more, the backs and the banners apart', op.kinds.map((k) => k.kind).join() === 'volume,back,other' && op.kinds[0].n > 250 && op.kinds[1].n === 51 && op.kinds[2].n === 2, op.kinds);
  const be = S.coverSet(both('be')); const b14 = be.covers.filter((c) => c.kind === 'volume' && c.volume === '14' && c.lang === 'ja');
  ok('Berserk 14: another edition of a volume is a cover of its own', b14.length === 3 && b14.some((c) => c.note === 'Digital Cover'), b14);
  const digital = F.mbRows('be').find((r) => r.index === '14' && r.note === 'Digital Cover'); const print = F.mbRows('be').find((r) => r.index === '14' && r.language === 'ja' && !r.note);
  ok('two editions: far apart; one picture at two sizes: near', S.hashFar(digital.hashes.dhash, print.hashes.dhash) > 10 && S.hashFar('00ff00ff00ff00ff', '00ff00ff00ff00fe') === 1);
  // A picture taken for the other one's only because of its place is set apart once its looks are known.
  const md14 = S.fromMangaDex(F.mdRows('be')).filter((r) => r.volume === '14' && r.lang === 'ja'); const two = [...S.fromMangaBaka([print])];
  ok('before: one, and marked as a guess', S.coverSet([...md14, ...two]).covers.length === 1 && S.coverSet([...md14, ...two]).covers[0].guessed === true);
  ok('after: two', S.coverSet([{ ...md14[0], hash: digital.hashes.dhash }, ...two]).covers.length === 2);
  const rated = S.fromMangaBaka([{ ...print, content_rating: 'pornographic' }, { ...digital, content_rating: 'suggestive' }]);
  ok('18+ pictures are not in the set at all while they are not allowed', S.coverSet(rated, { allow: (r) => r === 'safe' || r === 'suggestive' }).covers.length === 1 && S.coverSet(rated, { allow: () => true }).covers.length === 2);
  const src = (hash) => ({ from: '77', by: 'A source', kind: 'other', lang: 'und', small: 'http://127.0.0.1:9/c', big: 'http://127.0.0.1:9/c', full: 'http://127.0.0.1:9/c', hash });
  const v1 = vols.find((c) => c.volume === '1' && c.lang === 'ja'); const seen = S.coverSet([...both('fr'), src(v1.hash)]);
  ok("an extension's picture that is a volume's: not shown twice, but known to be had there", seen.covers.length === fr.covers.length && seen.covers.find((c) => c.all.includes('77')).volume === '1');
  ok("an extension's own picture: with the others, by its name", S.coverSet([...both('fr'), src('0123456789abcdef')]).covers.find((c) => c.by === 'A source')?.kind === 'other');
  // The hash made from pixels: a ramp that grows to the right is all ones, one that falls is none.
  const ramp = (f) => { const w = 90, h = 80; const d = new Uint8Array(w * h * 4); for (let i = 0; i < w * h; i++) d.fill(f(i % w), i * 4, i * 4 + 3); return S.hashPixels(d, w, h); };
  ok('the hash of pixels', ramp((x) => x * 2) === 'ffffffffffffffff' && ramp((x) => 200 - x * 2) === '0000000000000000');

  /* asking everybody, and what is kept */
  const run = async (w, o = {}) => { const got = []; const l = S.loadCovers(w, (a) => got.push(a), { langs: ['en'], ...o }); await l.done; return { got, last: got[got.length - 1], load: l }; };
  const w = F.work('fr'); alCover = w.cover; const T = Date.now(); let r = await run(w, { now: T });
  ok('asked: both catalogues, AniList without the account', asked.filter((u) => u.includes('mangadex')).length === 1 && asked.filter((u) => u.includes('mangabaka')).length === 1 && asked.includes('al:118586:false'), asked);
  ok('something to show from the first moment, everything at the end', r.got[0].set.covers.length === 1 && r.got[0].busy && !r.last.busy && r.last.set.covers.length === fr.covers.length + 1 && !r.last.failed.length, r.got.map((g) => [g.set.covers.length, g.busy]));
  asked.length = 0; r = await run(w, { now: T + 6 * 86400e3 }); ok('within the week: nothing is asked again', !asked.length && r.last.set.covers.length === fr.covers.length + 1, asked);
  r = await run({ ...w, key: 'md:other' }, { now: T + 6 * 86400e3 }); ok('the work under a better key: its answers are found', !asked.length);
  down = (u) => /mangabaka/.test(u); r = await run(w, { now: T + 8 * 86400e3 });
  ok('after a week everybody is asked; one that fails keeps its last answer and is named', asked.some((u) => /mangadex/.test(u)) && r.last.failed.join() === 'mb' && r.last.set.covers.length === fr.covers.length + 1, [r.last.failed, r.last.set.covers.length]);
  asked.length = 0; down = () => false; r = await run(w, { now: T + 8 * 86400e3 }); ok('then only the one that failed is asked again', asked.length === 1 && asked.every((u) => /mangabaka/.test(u)) && !r.last.failed.length, asked);
  meta.clear(); down = () => true; r = await run(F.work('op')); ok('no network at all: the cover the work already has', r.last.set.covers.length === 1 && r.last.failed.sort().join() === 'al,mb,md', r.last.failed); down = () => false;
  r = await run({ ...F.work('fr'), ids: {}, cover: undefined, key: 'src:1|/x' }); ok('a work nobody knows: an empty set, not a fault', !r.last.set.covers.length && !r.last.failed.length && !r.last.busy);
  meta.clear(); asked.length = 0; r = await run({ ...w, ids: { al: w.ids.al } }); ok('only AniList’s number known: MangaBaka finds the work by it', asked.includes('mangabaka of 118586') && r.last.set.covers.length > 100, asked);
  // The extensions: their addresses are never kept, one that breaks does not stop the rest, the ones not allowed are not asked.
  const called = []; const engine = { sources: async () => [{ id: '1', name: 'One' }, { id: '2', name: 'Two' }, { id: '3', name: 'For adults', warning: 'adult' }], details: async (id) => { called.push(id); if (id === '2') throw new Error('down'); return { sourceId: id, url: '/x', title: 'x', cover: 'http://127.0.0.1:9/one' }; } };
  const refs = ['1', '2', '3'].map((sourceId) => ({ sourceId, url: '/x', edition: 'main', linkedBy: 'id' })); meta.clear();
  r = await run({ ...w, sourceRefs: refs }, { engine: async () => engine, sources: (l) => l.filter((x) => x.warning !== 'adult') });
  ok('extensions: asked, named, the broken one told, the closed one left alone', called.sort().join() === '1,2' && r.last.set.covers.some((c) => c.by === 'One') && r.last.failed.join() === 'src', [called, r.last.failed]);
  ok('extensions: their addresses are not kept', !JSON.stringify([...meta]).includes('127.0.0.1'));
  // What the pictures look like, learnt by drawing them.
  const c = r.last.set.covers.find((x) => x.all.join() === 'md'); r.load.learn(c, 'aaaaaaaaaaaaaaaa'); await new Promise((d) => setTimeout(d, 350));
  ok('what was learnt of a picture is kept', JSON.stringify([...meta]).includes('aaaaaaaaaaaaaaaa'));

  meta.clear(); asked.length = 0; down = () => true; r = await run({ ...w, cover: undefined, sourceRefs: refs }, { engine: async () => engine, sources: (l) => l.filter((x) => x.warning !== 'adult') }); down = () => false;
  ok('every catalogue away: the covers of the extensions stand on their own', asked.length > 1 && r.last.set.covers.map((c) => c.by).join() === 'One' && !r.last.busy, [asked, r.last]);

  /* the chosen cover */
  const heard = []; S.onCoverChange((k) => heard.push(k));
  ok('none chosen: the work’s own', S.chosenCover(w) === undefined && (await S.coverUrlOf(w)) === w.cover);
  await S.chooseCover(w, { id: 'a', url: 'https://x/1', full: 'https://x/1f', volume: '3', lang: 'ar' });
  ok('chosen: shown, by whatever key the work has', S.chosenCover(w).volume === '3' && (await S.coverUrlOf(w)) === 'https://x/1' && S.chosenCover({ key: 'md:q', ids: { al: 118586 } })?.id === 'a' && heard.join() === w.key);
  await S.chooseCover(w, null); ok('taken back', S.chosenCover(w) === undefined && heard.length === 2);
  await S.chooseCover(w, { id: 'b', url: 'http://127.0.0.1:9/one', full: 'http://127.0.0.1:9/one' }, new Blob(['x'])); ok("an extension's: the picture itself is kept", S.chosenCover(w).kept === true && /^blob:/.test(await S.coverUrlOf(w)));
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
