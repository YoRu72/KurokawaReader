// What the Manga section reads from the open catalogues, against a stand-in made of their real answers (tests/data/manga):
// MangaDex and MangaBaka through their queues (paging, «slow down», a refusal, answers kept and used offline), every
// volume's covers in every language, the pictures as bytes, and which synopsis is shown. No request leaves the machine.
const path = require('node:path'); const fs = require('node:fs'); const esb = require('esbuild'); const SRC = path.join(__dirname, '..', 'src', 'manga'); const DATA = path.join(__dirname, 'data', 'manga');
const data = (n) => JSON.parse(fs.readFileSync(path.join(DATA, n), 'utf8'));
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const same = (what, got, want) => ok(what, JSON.stringify(got) === JSON.stringify(want), { got, want });
const md = data('md-manga.json'), mb = data('mb.json'), covers = data('md-covers.json'), agg = data('md-aggregate.json'); const CSM = md.csm.data[0].id, all = Object.values(md).flatMap((x) => x.data);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]), PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 5, 6]);
globalThis.__meta = new Map(); let skew = 0; const now0 = Date.now.bind(Date); Date.now = () => now0() + skew;
const S = { asked: [], mode: {}, running: 0, most: 0 }; const json = (o, status = 200, headers = {}) => ({ status, body: JSON.stringify(o), headers });
const many = Array.from({ length: 230 }, (_, i) => ({ id: `c${i}`, attributes: { volume: String(i + 1), fileName: `${i}.png`, locale: 'ja' }, relationships: [{ id: '11111111-1111-4111-8111-111111111111', type: 'manga' }] }));
function answer(o) {
  const u = new URL(o.url), m = S.mode[u.host]; if (m) { const r = m(u); if (r) return r; } const q = u.searchParams;
  if (u.host === 'api.mangadex.org') {
    if (u.pathname === '/manga') { const ids = q.getAll('ids[]'), t = (q.get('title') ?? '').toLowerCase(); return json({ result: 'ok', data: all.filter((x) => (ids.length ? ids.includes(x.id) : JSON.stringify([x.attributes.title, x.attributes.altTitles]).toLowerCase().includes(t))).slice(0, Number(q.get('limit'))) }); }
    if (u.pathname === '/cover') { const want = q.getAll('manga[]'), at = Number(q.get('offset')); const l = want[0].startsWith('1111') ? many : [...covers.csm.data, ...covers.sbr.data].filter((c) => want.includes(c.relationships[0].id)); return json({ result: 'ok', data: l.slice(at, at + 100), total: l.length, limit: 100, offset: at }); }
    const a = /^\/manga\/([^/]+)\/aggregate$/.exec(u.pathname); if (a) return json(a[1] === CSM ? agg.csm : { result: 'ok', volumes: [] });
    const one = all.find((x) => u.pathname === `/manga/${x.id}`); return one ? json({ result: 'ok', data: one }) : json({ result: 'error' }, 404);
  }
  if (u.host === 'api.mangabaka.org') {
    const p = u.pathname.replace('/v1', ''); if (p === '/series/search') return json(mb.search); if (p === '/series/1677') return json(mb.series); if (p === '/series/9') return json({ status: 200, data: { ...mb.series.data, id: 9, state: 'merged', merged_with: 1677 } });
    if (p === '/source/anilist/105778') return json({ status: 200, data: { series: [mb.series.data] } }); if (p === '/source/my-anime-list/5') return json({ status: 200, data: { series: [{ ...mb.series.data, id: 9, state: 'merged', merged_with: 1677 }] } });
    if (p === '/series/1677/images') return q.get('page') === '1' ? json({ ...mb.images1, pagination: { next: 'x' } }) : json({ ...mb.images, pagination: { next: null } }); return json(mb.none, 404);
  }
  if (u.host === 'uploads.mangadex.org') return { status: 200, body: (u.pathname.endsWith('.jpg') ? JPG : PNG).toString('base64'), headers: {} };
  return { status: 404, body: '', headers: {} };
}
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, length: 0, key: () => null }; let urls = 0; const revoked = []; URL.createObjectURL = () => `blob:${++urls}`; URL.revokeObjectURL = (u) => revoked.push(u);
globalThis.window = Object.assign(new EventTarget(), { setTimeout, clearTimeout, kurokawaTools: { http: async (o) => { S.asked.push(o); S.most = Math.max(S.most, ++S.running); await new Promise((r) => setTimeout(r, 3)); S.running--; if (S.mode.off) throw new Error('Unable to resolve host'); return { url: o.url, ...answer(o) }; } } });
const DB = `const j = (v) => (v instanceof Blob ? v : structuredClone(v)); export const db = { getMeta: async (k) => globalThis.__meta.get(k), setMeta: async (k, v) => { globalThis.__meta.set(k, j(v)); }, deleteMeta: async (k) => { globalThis.__meta.delete(k); } };`;
(async () => {
  const out = await esb.build({ stdin: { contents: `export * from './mangadex'; export * from './mangabaka'; export * from './covers'; export * from './synopsis'; export * from './works'; export { kept } from './catalogue';`, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, logLevel: 'error', plugins: [{ name: 'db', setup(b) { b.onResolve({ filter: /^\.\.?\/db$/ }, () => ({ path: 'db', namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: DB + ` export const STAMPED = /(?!)/; export const uid = () => 'u'; export const openMeta = async () => { throw new Error('no database'); };` })); } }] });
  const M = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64')); const last = () => new URL(S.asked[S.asked.length - 1].url); const asked = (re) => S.asked.filter((o) => re.test(o.url)).length;

  /* ---- MangaDex ---- */
  let r = await M.mdSearch('Chainsaw Man'); let q = last().searchParams;
  ok('MangaDex: every rating asked for (a work left out would never be known to be for adults), with authors, covers and relations', r.length > 3 && q.getAll('contentRating[]').length === 4 && q.getAll('includes[]').join() === 'author,artist,cover_art,manga' && r[0].authors.length === 1);
  ok('… with an honest name', S.asked.every((o) => o.headers['User-Agent'] === 'KurokawaTools/1.0' && !Object.keys(o.headers).some((h) => /referer|origin|cookie|authorization/i.test(h))));
  let n = S.asked.length; const a = await M.mdById(CSM), b = await M.mdById(CSM); ok('one work, kept: asked for once', a.at === `md:${CSM}` && b.at === a.at && S.asked.length === n + 1 && __meta.has(`mg:md:${CSM}`)); ok('no such id: null, and an address that is no id is not asked', (await M.mdById('99999999-9999-4999-8999-999999999999')) === null && (await M.mdById('../user')) === null && S.asked.length === n + 2);
  skew += 8 * 86400e3; S.mode.off = true; ok('a week old and no network: the kept one still serves', (await M.mdById(CSM)).at === a.at); S.mode.off = false;
  ok('several at once', (await M.mdByIds(all.slice(0, 7).map((x) => x.id))).length === 7);
  const work = (await (async () => { const al = data('al-manga.json').csm.data.Page.media[0]; const o = await esb.build({ stdin: { contents: `export { alFacts } from './facts';`, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', write: false }); const F = await import('data:text/javascript;base64,' + Buffer.from(o.outputFiles[0].text).toString('base64')); return F.alFacts(al); })());
  let w = M.buildWorks([work]).works[0]; const found = await M.mdOf(w); const bak = await M.mbOf(w); w = M.buildWorks([work, ...found, bak]).works.find((x) => x.key === 'al:105778');
  ok('from an AniList work to its entries there: editions, other languages, ids', w.editions.map((e) => e.id).join() === 'main,fan-colour,colour' && w.ids.mb === 1677 && w.synopses.length > 3, w.editions);
  const line = await M.mdOutline(w); ok('its volumes and their chapters, in order, the ones without a volume last', line[0].volume === '1' && line[0].chapters.slice(0, 3).join() === '1,2,3' && line[line.length - 1].volume === 'none' && line.length > 20);
  ok('an entry without volumes: an empty outline', (await M.mdOutline({ ids: { md: [all[9].id] }, editions: [] })).length === 0);

  /* ---- MangaBaka ---- */
  r = await M.mbSearch('solo leveling'); ok('MangaBaka: a search', r.length === mb.search.data.length && r.every((f) => f.from === 'mb')); ok('an entry joined to another: the one that is left', (await M.mbById(9)).at === 'mb:1677' && (await M.mbOf({ ids: { mal: 5 } })).at === 'mb:1677'); ok('ids it does not know', (await M.mbOf({ ids: { al: 1, kt: '2' } })) === null && (await M.mbOf({ ids: {} })) === null);

  /* ---- limits and refusals ---- */
  let hits = 0; S.mode['api.mangadex.org'] = () => (++hits === 1 ? json({}, 429, { 'X-RateLimit-Retry-After': String(Math.floor(Date.now() / 1000) + 2) }) : null); let t = now0(); r = await M.mdSearch('Naruto'); ok('told to slow down: waits as long as it says, then goes on', r.length > 0 && hits === 2 && now0() - t >= 900 && now0() - t < 4000, now0() - t);
  hits = 0; S.mode['api.mangadex.org'] = () => { hits++; return json({}, 403); }; const why = await M.mdSearch('One Piece').catch((e) => e); await M.mdSearch('Solo').catch(() => 0); await M.mdById(all[1].id).catch(() => 0); ok('refused: not asked again for a while, in no other way', why.kind === 'busy' && hits === 1 && M.mdClosed() > 10 * 60e3); skew += 21 * 60e3; S.mode['api.mangadex.org'] = null; ok('… and later it is', (await M.mdSearch('Solo')).length > 0);
  hits = 0; S.mode['api.mangabaka.org'] = () => { hits++; return { status: 502, body: '<html>', headers: {} }; }; for (let i = 0; i < 6; i++) await M.mbSearch(`x${i}`).catch(() => 0); ok('failing again and again: left alone for a few minutes', hits === 8 && M.mbClosed() > 0, hits);
  ok('… what was kept still serves', (await M.mbById(1677)).at === 'mb:1677'); skew += 6 * 60e3; S.mode['api.mangabaka.org'] = () => ({ status: 200, body: '<html>check</html>', headers: {} }); ok('a page in place of an answer is a failure, not «nothing there»', (await M.mbSearch('y').catch((e) => e)).kind === 'bad'); S.mode['api.mangabaka.org'] = null;
  const ac = new AbortController(); const gone = M.mdSearch('late', { signal: ac.signal }).catch((e) => e.kind); ac.abort(); ok('left before it came', (await gone) === 'cancelled');

  /* ---- covers ---- */
  const parts = []; let c = await M.coversOf(w, { onPart: (x) => parts.push(x.length) });
  ok('covers: every language of both catalogues, told as they come', c.covers.length > 60 && !c.failed.length && parts.length === 3 && parts[2] === parts[1] /* (when both have answered) */ && new Set(c.covers.map((x) => x.lang)).size > 5 && new Set(c.covers.map((x) => x.from)).size === 2, [c.covers.length, parts]);
  const V = (k) => c.covers.filter(k); const sbr = await M.coversOf({ ids: {}, editions: [{ id: 'main', md: 'b30dfee3-9d1d-4e8d-bfbe-8fcabc3c96f6' }, { id: 'colour', md: '1044287a-73df-48d0-b0b2-5327f32dd651' }] });
  ok('… of every edition, each under its own name, the plain one first', sbr.covers.length === covers.sbr.data.length && sbr.covers[0].edition === 'main' && sbr.covers.filter((x) => x.edition === 'colour').length > 5 && M.coverFor(sbr.covers, '1', { langs: ['ja'], edition: 'colour' }).full.includes('1044287a'), sbr.covers.length); ok('… and the English first volume is there once', V((x) => x.edition === 'main' && x.volume === '1' && x.lang === 'en' && x.kind === 'front').length === 1);
  const key = (x) => [x.edition, x.volume, x.lang, x.kind].join('|'); ok('… where both have the same one, the first catalogue\'s stands', V((x) => x.from === 'mb' && V((y) => y.from === 'md' && key(y) === key(x)).length).length === 0 && V((x) => x.kind === 'back').length > 0);
  const fr = V((x) => x.edition === 'main' && x.kind === 'front' && x.volume).map((x) => Number(x.volume)); ok('… in order of the volumes', fr.every((x, i) => !i || fr[i - 1] <= x), fr);
  same('… the three sizes', (({ small, large, full }) => [small, large, full].map((x) => x.split('/').pop()))(V((x) => x.from === 'md' && x.volume === '1' && x.lang === 'ja' && x.edition === 'main')[0]), ['59ade418-3590-4d7b-91b0-24c8feaa845f.png.256.jpg', '59ade418-3590-4d7b-91b0-24c8feaa845f.png.512.jpg', '59ade418-3590-4d7b-91b0-24c8feaa845f.png']);
  ok('the languages, the most complete first', M.coverLangs(c.covers)[0].volumes >= M.coverLangs(c.covers)[1].volumes && M.coverLangs(sbr.covers, 'colour')[0].lang === 'ja');
  same('a volume\'s cover: the language chosen, else one near it, else the original\'s, else any', [['de'], ['es-419'], ['ar']].map((langs) => M.coverFor(c.covers, '01', { langs, origin: 'ja' }).lang), ['de', 'es-419', 'ja']); ok('… none of that volume', M.coverFor(c.covers, '999') === undefined && M.coverFor([], null) === undefined);
  n = asked(/\/cover\?/); const big = await M.mdCovers(['11111111-1111-4111-8111-111111111111']); same('a long series: every page of the list, once', [big.length, asked(/\/cover\?/) - n, big[229].volume], [230, 3, '230']);
  const mk = (o) => ({ volume: '1', lang: 'ja', edition: 'main', kind: 'front', from: 'x', small: '', large: '', full: Math.random().toString(), ...o }); same('two printings from one catalogue stay, one picture twice does not', [M.mergeCovers([mk({}), mk({})]).length, M.mergeCovers([mk({ hash: 'h' }), mk({ hash: 'h', lang: 'en' })]).length, M.mergeCovers([mk({})], [mk({}), mk({ kind: 'back' })]).length], [2, 1, 2]);
  same('volumes as they are written', ['01', '1.0', '20.5', 'none', '', null, 'Omnibus 2'].map(M.volumeOf), ['1', '1', '20.5', null, null, null, 'Omnibus 2']);
  ok('a picture rated for adults only when they are shown', M.fromMb([{ id: 1, index: '1', type: 'volume', language: 'ja', content_rating: 'erotica', image: { raw: { url: 'https://x/1' } } }])[0].adult === true && (await M.coversOf({ ids: { mb: 5 }, editions: [], cover: 'https://a/b.jpg', origin: 'ja' })).covers[0].from === 'work');
  __meta.clear(); S.mode['api.mangabaka.org'] = () => ({ status: 500, body: '', headers: {} }); c = await M.coversOf(w); ok('one catalogue out of reach: the other\'s covers, and it is said', c.covers.length > 20 && c.failed.join() === 'mb'); S.mode['api.mangabaka.org'] = null;

  /* ---- pictures ---- */
  const pic = c.covers.find((x) => x.from === 'md'); n = S.asked.length; const [p1, p2] = await Promise.all([M.picture(pic.small), M.picture(pic.small)]); ok('a picture comes through the app\'s own request, once', p1.size === JPG.length && p2.type === 'image/jpeg' && S.asked.length === n + 1 && S.asked[n].binary === true);
  await new Promise((q2) => setTimeout(q2, 10)); await M.picture(pic.small); ok('… and is kept', S.asked.length === n + 1 && (await M.picturesSize()).n === 1); S.mode['uploads.mangadex.org'] = () => ({ status: 200, body: Buffer.from('<html>no</html>').toString('base64'), headers: {} }); ok('a page in place of a picture is refused, and not kept', /not a picture/.test(String(await M.picture(pic.full).catch((e) => e))) && !__meta.has(`mgp:${pic.full}`)); S.mode['uploads.mangadex.org'] = null;
  const s1 = await M.pictureSrc(pic.small), s2 = await M.pictureSrc(pic.small); s1.release(); s1.release(); ok('one address for all who show it, only let go when the last one is done', s1.src === s2.src && !revoked.length); S.most = 0; await Promise.all(c.covers.filter((x) => x.from === 'md').slice(0, 12).map((x) => M.picture(x.large))); ok('at most five at once from one place', S.most <= 5, S.most);
  await M.keepCover('al:1', pic.small); await M.clearPictures(); ok('the library\'s own covers outlive the emptied store, and follow their work', (await M.picturesSize()).n === 0 && !__meta.has(`mgp:${pic.small}`) && (await M.keptCover('al:1')).size === JPG.length && (await M.moveCover('al:1', 'al:2'), !(await M.keptCover('al:1')) && !!(await M.keptCover('al:2'))) && (await M.dropCover('al:2'), !(await M.keptCover('al:2'))));

  /* ---- synopses ---- */
  const T = (lang, text = `${lang} `.repeat(40), from = 'md') => ({ lang, text, from }); const L = [T('en'), T('ja'), T('fr'), T('ar'), T('pt-BR')]; const P = (list, p) => { const x = M.pickSynopsis(list, p); return x && `${x.lang}:${x.why}`; };
  same('synopsis: the work\'s language, the app\'s, his others in order, English, whatever there is', [P(L, { work: 'fr', app: 'ar' }), P(L, { app: 'ar' }), P(L, { app: 'ko', user: ['pt', 'ja'] }), P(L, { app: 'ko' }), P([T('de'), T('it')], { app: 'ko' }), P([], { app: 'en' }), P([T('und', 'x y z')], { app: 'en' })], ['fr:work', 'ar:app', 'pt-BR:user', 'en:english', 'de:any', null, 'und:any']);
  ok('… a chosen language nobody wrote it in falls through, nothing is made up', P([T('en')], { work: 'ar', app: 'ja' }) === 'en:english'); ok('… Japanese in Latin letters is not Japanese', P([T('ja-Latn'), T('en')], { app: 'ja' }) === 'en:english');
  same('… the fuller of two in one language', M.pickSynopsis([T('en', 'Short.'), T('en', 'A long one. '.repeat(12), 'mb')], { app: 'en' }).from, 'mb'); same('the languages offered: his first', M.synopsisLangs([T('fr'), T('en'), T('ar'), T('en'), T('ja')], { app: 'ar', user: ['ja'] }), ['ar', 'ja', 'en', 'fr']);
  same('cleaned: tags, marks, credits, lists of links', [M.cleanSynopsis('A boy &amp; his <i>dog</i>.<br><br>\nSecond.\n\n(Source: VIZ Media)'), M.cleanSynopsis('**Denji** meets [Power](https://x.example/p).\n\n---\n**Links:**\n- [Official English](https://a.example)\n- [Wiki](https://b.example)'), M.cleanSynopsis('Line one\r\nLine two\r\n\r\n\r\n\r\nEnd &#8230;'), M.cleanSynopsis(null), M.cleanSynopsis('فتى وكلبه.\n(المصدر: موقع)')], ['A boy & his dog.\n\nSecond.', 'Denji meets Power.', 'Line one\nLine two\n\nEnd …', '', 'فتى وكلبه.']);
  ok('every synopsis of the catalogues is somebody\'s, with its place', w.synopses.every((s) => s.text && s.from && s.lang) && !/https?:|<\/?\w+>|\*\*/.test(w.synopses.map((s) => s.text).join()));

  console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(String(e.stack).slice(0, 200), String(e.stack).split('\n').filter((l) => /mangameta/.test(l)).join('\n')); process.exit(1); });
