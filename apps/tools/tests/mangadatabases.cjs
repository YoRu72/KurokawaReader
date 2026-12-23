// The databases that fill what the catalogues leave open on a work (src/manga/moreVoices.ts), against a stand-in made of
// their real answers cut short (tests/data/manga/databases.json; Bangumi's are invented in its own form, since its data is
// not to be handed on): which entry is taken for a work and which is not, what each of them adds, that one asked for nothing
// is not asked, several works in one question, «slow down» short and long, the switches, AniList and MangaDex both away,
// the page drawn before any of them is asked, and what they say of its age. No request leaves the machine.
// Run: node tests/mangadatabases.cjs
const path = require('node:path'), fs = require('node:fs'), esb = require('esbuild'); const SRC = path.join(__dirname, '..', 'src', 'manga');
const D = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'manga', 'databases.json'), 'utf8'));
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c || x === undefined ? '' : JSON.stringify(x).slice(0, 1200)); if (!c) fails++; }; const same = (what, got, want) => ok(what, JSON.stringify(got) === JSON.stringify(want), { got, want });
class Mem { constructor() { this.m = new Map(); } getItem(k) { return this.m.get(k) ?? null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } key(i) { return [...this.m.keys()][i] ?? null; } get length() { return this.m.size; } }
globalThis.localStorage = new Mem(); globalThis.sessionStorage = new Mem(); globalThis.__meta = new Map(); globalThis.__names = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms)); const json = (o, status = 200, headers = {}) => ({ status, body: JSON.stringify(o), headers });

/* ---------- the stand-in ---------- */
// An invented comic with a novel of the same name, eight volumes and the volumes of another work that is called nearly so.
const bgm = (id, name, o = {}) => ({ id, type: 1, name, name_cn: o.cn ?? '', platform: o.novel ? '小说' : '漫画', series: !!o.series, date: o.date ?? null, nsfw: !!o.nsfw, volumes: o.volumes ?? 0, eps: 0, summary: o.text ?? '', tags: (o.tags ?? []).map((n) => ({ name: n, count: 9 })), images: o.pic === false ? null : { large: `http://lain.bgm.tv/pic/cover/l/${id}.jpg`, medium: `https://lain.bgm.tv/r/800/pic/cover/l/${id}.jpg`, common: `https://lain.bgm.tv/r/400/pic/cover/l/${id}.jpg` }, infobox: Object.entries({ 作者: o.maker ?? '霧島 紙子', ...(o.box ?? {}) }).map(([key, value]) => ({ key, value })) });
const LANTERN = [
  bgm(900, '紙灯籠の町', { novel: true, series: true, date: '2012-04-01', volumes: 3 }),
  bgm(901, '紙灯籠の町（漫画）', { cn: '纸灯笼之町', series: true, date: '2014-02-07', volumes: 8, text: '纸灯笼照亮的小镇上，邮递员每天把信送到再也没有人住的房子里。有一天，她收到了一封写给自己的信，寄信人是二十年前的小镇。', tags: ['治愈', '漫画'], box: { 连载杂志: '月刊こもれび(→週刊あさぎり)→あさぎりWeb', 出版社: '青磁社', 开始: '2013年9月号', 结束: '2018-03-01', 别名: [{ v: 'Paper Lantern Town' }] } }),
  ...Array.from({ length: 8 }, (_, i) => bgm(910 + i, `紙灯籠の町 (${i + 1})`, { date: `201${4 + Math.floor(i / 2)}-0${1 + i}-07`, box: { ISBN: `97840${String(10000000 + i)}`, ...(i === 0 ? { '版本:台版': [{ k: '语言', v: '繁体中文' }, { k: '发售日', v: '2015-06-10' }, { k: 'ISBN', v: '978-957-0000-01-2' }] } : {}) } })),
  bgm(930, '紙灯籠の町 設定資料集', { date: '2018-09-01' }), bgm(931, '紙灯籠の町の猫 (1)', { maker: '別の人', date: '2016-01-01' }),
];
const S = { asked: [], mode: {}, off: false }; const hosts = () => S.asked.reduce((n, o) => { const h = new URL(o.url).host; n[h] = (n[h] ?? 0) + 1; return n; }, {}); const clear = () => { S.asked.length = 0; };
const ALL = [D.keel, D.lucky];
function answer(o) {
  const u = new URL(o.url), q = u.searchParams, m = S.mode[u.host]; if (m) { const r = m(u, o); if (r) return r; }
  if (u.host === 'api.mangaupdates.com') { const x = ALL.find((w) => u.pathname.endsWith(`/series/${w.mu.series_id}`)); return x ? json(x.mu) : json({}, 404); }
  if (u.host === 'kitsu.io') { if (o.headers.Accept !== 'application/vnd.api+json') return json({}, 406); const x = ALL.find((w) => u.pathname.endsWith(`/manga/${w.kt.id}`)); return x ? json({ data: x.kt }) : json({}, 404); }
  if (u.host === 'query.wikidata.org') { const ids = [...q.get('query').matchAll(/\(wdt:(P\d+) "([^"]+)"\)/g)].map((x) => `${x[1]}:${x[2]}`), items = new Set(D.wd.filter((r) => r.p.value === 'k' && ids.includes(r.v.value)).map((r) => r.s.value)); return json({ results: { bindings: D.wd.filter((r) => items.has(r.s.value)) } }); }
  if (u.host === 'api.bgm.tv') { const word = JSON.parse(o.body).keyword.split(' ')[0], l = LANTERN.filter((x) => x.name.includes(word)); const at = Number(q.get('offset')); return json({ data: l.slice(at, at + 20), total: l.length }); }
  if (u.host === 'mediaarts-db.artmuseums.go.jp') return json({ results: { bindings: q.get('query').includes('とっても!ラッキーマン') ? D.ma : [] } });
  if (u.host === 'graphql.anilist.co') { const id = JSON.parse(o.body).variables?.id, x = ALL.find((w) => w.al.id === id); return json({ data: { Media: x?.al ?? null } }); }
  if (u.host === 'api.mangabaka.org') { const p = u.pathname.replace('/v1', ''), x = ALL.find((w) => p === `/series/${w.mb.id}` || p === `/source/anilist/${w.al.id}`); return x ? json({ status: 200, data: p.startsWith('/source') ? { series: [x.mb] } : x.mb }) : json({ status: 404 }, 404); }
  return json({ data: [] }, u.host === 'api.mangadex.org' ? 200 : 404);
}
globalThis.window = Object.assign(new EventTarget(), { setTimeout, clearTimeout, kurokawaTools: { http: async (o) => { S.asked.push(o); await wait(3); if (S.off) throw new Error('Unable to resolve host'); return { url: o.url, ...answer(o) }; } } }); globalThis.fetch = async () => { throw new Error('no network here'); };
const DB = `const j = (v) => (v === undefined ? v : structuredClone(v)); export const uid = () => 'u'; export const STAMPED = /(?!)/; export const openMeta = async () => { throw new Error('no database'); }; export const db = { getMeta: async (k) => j(globalThis.__meta.get(k)), setMeta: async (k, v) => { globalThis.__meta.set(k, j(v)); }, deleteMeta: async (k) => { globalThis.__meta.delete(k); } };`;
/** The module as it is after a start: queues open, nothing paused. */
async function start() {
  const out = await esb.build({ stdin: { contents: ['facts', 'works', 'policy', 'rated', 'moreTie', 'moreVoices', 'mangaupdates', 'kitsu', 'wikidata', 'bangumi', 'mediaarts', 'workLoad', 'covers', 'prefs'].map((m) => `export * from './${m}';`).join(' ') + ` export { handOver } from './workLoad'; export { coverSet, fromMore as inSet } from './coverSet'; export { coverAskers } from './coverCatalogues';`, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, logLevel: 'error', loader: { '.css': 'empty', '.ttf': 'empty', '.woff2': 'empty', '.wasm': 'empty', '.svg': 'empty' }, plugins: [{ name: 'stubs', setup(b) {
    b.onResolve({ filter: /^\.\.?\/db$/ }, () => ({ path: 'db', namespace: 'stub' })); b.onResolve({ filter: /\/nameFeed$/ }, () => ({ path: 'names', namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: a.path === 'db' ? DB : 'const put = (l) => { globalThis.__names.push(l); }; export const heardMore = put; export const heardAniList = () => {}; export const heardMangaDex = () => {};' }));
  } }] });
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text + `\n//${Math.random()}`).toString('base64'));
}
const signal = () => new AbortController().signal;

(async () => {
  let M = await start();
  /** A work as a page has it, and what the databases make of it. */
  const pool = (...facts) => { const p = new M.WorkPool().add(...facts), key = p.out().works[0].key; return { p, key, work: () => p.get(key), facts: () => p.factsOf(key) }; };
  const ask = async (x, o = {}) => { const said = []; const r = await M.askMore(() => { const work = x.work(); return work && { work, facts: x.facts() }; }, (f) => { said.push(f); x.p.add(f); }, { signal: signal(), wait: 0, langs: ['en', 'ar'], ...o }); return { ...r, said, by: said.map((f) => f.from) }; };
  const lantern = (o = {}) => ({ from: 'al', at: `al:${o.al ?? 77}`, full: true, ids: { al: o.al ?? 77 }, titles: [{ text: 'Kami Tourou no Machi', lang: 'ja-Latn', kind: 'main', from: 'al' }, { text: '紙灯籠の町', lang: 'ja', kind: 'main', from: 'al' }], authors: ['Kamiko Kirishima'], authorsAlt: ['霧島紙子'], synopses: [], origin: 'ja', format: 'manga', year: 2013, status: 'finished', volumes: 8, adult: false, ...o.f });

  /* ---------- whose entry it is ---------- */
  const k = M.knownOf(pool(lantern()).work(), [lantern()]); const c = (o) => ({ names: ['紙灯籠の町'], makers: ['霧島 紙子'], year: 2013, ...o });
  same('by name: the same name, maker and year', M.byName(k, c()), true);
  same('… not another maker, nor nobody named', [M.byName(k, c({ makers: ['別の人'] })), M.byName(k, c({ makers: [] }))], [false, false]);
  same('… not twelve years later, not the novel, not a fan\'s work', [M.byName(k, c({ year: 2025 })), M.byName(k, c({ novel: true })), M.byName(k, c({ fan: true }))], [false, false, false]);
  same('… and a fan\'s work is not the original', M.byName({ ...k, w: { ...k.w, doujinshi: true } }, c()), false);
  same('… a one-shot is not the series that grew out of it', M.byName({ ...k, w: { ...k.w, format: 'oneshot' } }, c({ volumes: 8 })), false);
  same('by number: a number typed in wrong is seen by name and maker', [M.byNumber(k, c({ year: undefined })), M.byNumber(k, c({ names: ['別の話'], makers: ['別の人'] })), M.byNumber(k, c({ names: ['紙灯籠の町'], makers: ['別の人'] }))], [true, false, false]);
  const small = LANTERN.map(M.bgSmall); same('of a novel, a comic, its volumes and a book about it: the comic', M.bgPick(small, k)?.id, 901);
  same('… its volume alone is not the work', M.bgPick(small.filter((x) => x.id === 910), k), null);
  same('… a number that is the novel\'s changes nothing', M.bgPick(small, k, [900])?.id, 901);
  same('volumes are read out of their names', ['紙灯籠の町 (12)', '紙灯籠の町 12', '紙灯籠の町 第3巻', '紙灯籠の町！ (05)', '紙灯籠の町 XIV', '紙灯籠の町の猫 (1)', '紙灯籠の町 設定資料集', '紙灯籠の町'].map((x) => M.volumeIn(x, '紙灯籠の町（漫画）')?.v ?? null), ['12', '12', '3', '5', '14', null, null, null]);
  same('magazines written one after another', M.manyIn('月刊こもれび(→週刊あさぎり)→あさぎりWeb、別冊'), ['月刊こもれび', '週刊あさぎり', 'あさぎりWeb', '別冊']);

  /* ---------- what each adds, and how often it is asked ---------- */
  const keel = pool(M.alFacts(D.keel.al), M.mbFacts(D.keel.mb)); let r = await ask(keel); let w = keel.work();
  same('a work with its volumes in no database: each asked once, and only what is needed', hosts(), { 'api.mangaupdates.com': 1, 'query.wikidata.org': 1, 'api.bgm.tv': 2, 'mediaarts-db.artmuseums.go.jp': 1 });
  same('the magazine and the house', [w.magazines, w.publishers], [['Shounen Rival'], ['Kodansha']]); same('the exact first and last day are the catalogues\' own', [w.began, w.ended], ['2008-10-04', '2012-07-04']);
  ok('a name in a language nobody had', w.titles.some((t) => t.lang === 'fr' && t.text === 'Buster Keel !'), w.titles); same('nothing changed what it is: its number, year, format, rating', [w.key, w.year, w.format, w.adult ?? false, w.origin], ['al:41027', 2008, 'manga', false, 'ja']);
  ok('people and magazines are told to the names book, in each script', globalThis.__names.some((l) => l.same?.some((s) => s.sort === 'magazine' && s.names.includes('月刊少年ライバル') && s.names.includes('Monthly Shōnen Rival'))), globalThis.__names);
  clear(); const again = pool(M.alFacts(D.keel.al), M.mbFacts(D.keel.mb)); await ask(again); same('opened a second time: nobody is asked, the same is there', [S.asked.length, again.work().magazines], [0, ['Shounen Rival']]);
  clear(); const lucky = pool(M.alFacts(D.lucky.al)); await ask(lucky); w = lucky.work(); same('older volumes, with their days and numbers', w.books?.map((b) => [b.volume, b.day, b.from]), [['1', '1994-02', 'ma'], ['2', '1994-05', 'ma'], ['3', '1994-07-09', 'ma'], ['4', '1994-10', 'ma']]); ok('a name in Arabic is asked for, and not made up', !w.titles.some((t) => t.lang === 'ar'), w.titles);

  M = await start(); globalThis.__meta.clear(); clear(); await Promise.all([pool(M.alFacts(D.keel.al)), pool(M.alFacts(D.lucky.al))].map((x) => ask(x))); same('two works at once: one question to Wikidata', hosts()['query.wikidata.org'], 1);

  /* ---------- volumes, their days, editions, covers; a synopsis ---------- */
  clear(); let l = pool(lantern()); r = await ask(l, { langs: ['en', 'zh'] }); w = l.work(); same('Bangumi is asked by the name at home and its maker', JSON.parse(S.asked.find((o) => o.url.includes('bgm.tv')).body), { keyword: '紙灯籠の町 霧島紙子', filter: { type: [1] } });
  same('eight volumes, dated, and the first one\'s edition elsewhere', [new Set(w.books.map((b) => b.volume)).size, w.books[0], w.books.find((b) => b.lang === 'zh-Hant')], [8, { volume: '1', lang: 'ja', day: '2014-01-07', isbn: '9784010000000', from: 'bg' }, { volume: '1', lang: 'zh-Hant', day: '2015-06-10', isbn: '9789570000012', from: 'bg' }]);
  same('the magazines and the house', [w.magazines, w.publishers], [['月刊こもれび', '週刊あさぎり', 'あさぎりWeb'], ['青磁社']]); same('its Chinese name and synopsis, as they are written there', [w.titles.find((t) => t.from === 'bg' && t.lang === 'zh')?.text, w.synopses[0]?.lang.slice(0, 2), w.synopses[0]?.from], ['纸灯笼之町', 'zh', 'bg']); same('… what readers tag it with is not made its own', w.tags ?? [], []);
  clear(); let cov = await M.coversOf(w, { net: {} }); same('covers: the volumes no catalogue has, asked for nothing new', [cov.covers.filter((x) => x.from === 'bg').map((x) => x.volume).join(), S.asked.filter((o) => o.url.includes('bgm.tv')).length, cov.covers.find((x) => x.volume === '1').lang, cov.covers[0].full.startsWith('https:')], ['1,2,3,4,5,6,7,8', 0, 'ja', true]);
  { const x = M.coverSet(M.inSet(await M.moreCovers(w, new Set(), {}))); same('… and in the covers page they are eight pictures of eight volumes', [x.covers.length, new Set(x.covers.map((y) => y.id)).size, x.covers[0].volume, x.covers[0].from], [8, 8, '1', 'bg']); }
  same('a picture of chapter 142 is no volume 142', M.volumesIn([{ volume: '10', kind: 'front' }, { volume: '142', kind: 'chapter' }, { volume: '2', kind: 'front' }, { volume: '2', kind: 'back' }, { volume: null, kind: 'front' }]), ['2', '10']);
  same('… and nobody is asked when every volume is there', (await M.moreCovers(w, new Set(['1', '2', '3', '4', '5', '6', '7', '8']))).length, 0);

  { // A series that still runs: Bangumi has no count of its volumes, and gives twenty entries at a time.
    const run = [bgm(700, '長い川', { series: true, date: '2003-04-01', box: { 开始: '2002-06-10' } }), ...Array.from({ length: 47 }, (_, i) => bgm(701 + i, `長い川 (${i + 1})`, { date: `20${String(3 + Math.floor(i / 12)).padStart(2, '0')}-${String(1 + (i % 12)).padStart(2, '0')}-07` })), ...Array.from({ length: 80 }, (_, i) => bgm(800 + i, `長い川の別の本${i}`))];
    LANTERN.push(...run); clear(); const x = pool(lantern({ al: 78, f: { titles: [{ text: '長い川', lang: 'ja', kind: 'main', from: 'al' }], year: 2002, status: 'ongoing', volumes: undefined } })); await ask(x);
    same('a series that still runs: every volume, and no page after the first that brings nothing', [x.work().books?.length, hosts()['api.bgm.tv']], [47, 4]); LANTERN.splice(-run.length);
    const closed = pool(lantern({ f: { status: 'ongoing' } })); closed.p.add({ from: 'bg', at: 'bg:1', tie: [closed.key], full: true, ids: {}, titles: [], authors: [], synopses: [], began: '2013-09-01', ended: '2018-03-01' }); same('… and it has no last day, though its first part was closed', [closed.work().began, closed.work().ended ?? null], ['2013-09-01', null]);
  }

  /* ---------- who is not asked ---------- */
  const none = async (what, x, o) => { clear(); const got = await ask(x, o); same(what, [S.asked.length, got.by], [0, []]); };
  M = await start(); globalThis.__meta.clear();
  await none('a fan\'s work: nobody is asked', pool(lantern({ f: { doujinshi: true } }))); await none('a work for adults while they are off: nobody is asked', pool(lantern({ f: { adult: true, rating: 'explicit' } })));
  await none('what is never shown: nobody is asked, whatever is on', (M.setMangaPrefs({ adult: true }), pool({ ...lantern({ f: { adult: true, rating: 'explicit' } }), young: 'yes' }))); M.setMangaPrefs({ adult: false });
  await none('a work that lacks nothing: nobody is asked', pool(lantern({ f: { magazines: ['A'], publishers: ['B'], books: [{ volume: '1', lang: 'ja', day: '2014-02-07', from: 'md' }] } })), { langs: ['en'] });
  M.setMangaPrefs({ dataOff: ['mu', 'kt', 'wd', 'bg', 'ma'] }); await none('all switched off: nobody is asked', pool(M.alFacts(D.keel.al), M.mbFacts(D.keel.mb)));
  M.setMangaPrefs({ dataOff: ['mu'] }); clear(); const noMu = pool(M.alFacts(D.keel.al), M.mbFacts(D.keel.mb)); r = await ask(noMu); same('one switched off: the next one that knows it is asked', [hosts()['api.mangaupdates.com'] ?? 0, hosts()['kitsu.io'], noMu.work().magazines], [0, 1, ['Shounen Rival']]); M.setMangaPrefs({ dataOff: [] });
  { globalThis.__meta.clear(); clear(); const stop = new AbortController(), x = pool(lantern()); const p = M.askMore(() => ({ work: x.work(), facts: x.facts() }), () => undefined, { signal: stop.signal }); await wait(60); stop.abort(); await p; await wait(300); same('a page left again at once: nobody was asked', S.asked.length, 0); }

  /* ---------- «slow down», away, wrong ---------- */
  M = await start(); globalThis.__meta.clear(); clear(); let n = 0; S.mode['api.mangaupdates.com'] = () => (n++ ? null : json({}, 429, { 'retry-after': '1' })); let t = Date.now(); const slow = pool(M.alFacts(D.keel.al), M.mbFacts(D.keel.mb)); r = await ask(slow); same('«slow down» for a second: waited, asked again, answered', [n, Date.now() - t >= 1000, slow.work().magazines, r.all], [2, true, ['Shounen Rival'], true]);
  M = await start(); globalThis.__meta.clear(); clear(); n = 0; S.mode['api.mangaupdates.com'] = () => (n++, json({}, 429, { 'retry-after': '3600' })); t = Date.now(); const long = pool(M.alFacts(D.keel.al), M.mbFacts(D.keel.mb)); r = await ask(long); t = Date.now() - t; await ask(pool(M.alFacts(D.lucky.al), M.mbFacts(D.lucky.mb))); same('… for an hour: not waited for, not asked again, the others go on', [n, t < 3000, long.work().magazines, r.all], [1, true, ['Shounen Rival'], false]); delete S.mode['api.mangaupdates.com'];
  M = await start(); globalThis.__meta.clear(); S.mode['api.bgm.tv'] = () => json({}, 503); l = pool(lantern()); r = await ask(l); same('one that is away takes nothing away', [r.all, l.work().titles.length], [false, 2]); delete S.mode['api.bgm.tv'];
  M = await start(); globalThis.__meta.clear(); S.mode['api.mangaupdates.com'] = () => json({ ...D.lucky.mu, series_id: D.keel.mu.series_id }); const wrong = pool(M.alFacts(D.keel.al), M.mbFacts(D.keel.mb)); r = await ask(wrong); ok('a number that leads to another work: its word is not taken', !r.by.includes('mu') && !wrong.work().magazines?.includes('Shuukan Shounen Jump'), r.by); delete S.mode['api.mangaupdates.com'];

  /* ---------- a page: drawn first; with AniList and MangaDex away; opened again ---------- */
  M = await start(); globalThis.__meta.clear(); clear(); const side = () => S.asked.filter((o) => !/anilist\.co|mangadex\.org|mangabaka\.org/.test(o.url)).length; const open = async (key, o = {}) => { const seen = [], stop = new AbortController(); await M.loadWork(key, (x) => seen.push(x), { signal: stop.signal, more: true, ...o }); const at = { drawn: seen.length, side: side() }; await wait(o.for ?? 1500); return { seen, stop, at, last: seen.at(-1) }; };
  const away = () => { S.mode['graphql.anilist.co'] = () => json({ errors: [{ status: 503 }] }, 503); S.mode['api.mangadex.org'] = () => json({}, 503); }; away();
  let p = await open('mb:11265'); same('AniList and MangaDex both away: the page is drawn before a database is asked', [p.at.drawn > 0, p.at.side], [true, 0]); same('… and has its magazine, house, days and names', [p.last.work.magazines, p.last.work.publishers, p.last.work.began, p.last.work.titles.some((x) => x.lang === 'fr')], [['Shounen Rival'], ['Kodansha'], '2008-10-04', true]); ok('… its maker is found in his own letters', p.last.facts.some((f) => f.authorsAlt?.includes('坂本憲司郎')), p.last.facts.map((f) => f.from)); p.stop.abort();
  clear(); S.off = true; p = await open('mb:11265', { for: 700 }); same('opened again without any network: it is all still there', [p.last.work.magazines, p.last.work.titles.some((x) => x.lang === 'fr')], [['Shounen Rival'], true]); ok('… from the first drawing on', !!p.seen[0].work.magazines?.length, p.seen[0].work.magazines); p.stop.abort(); S.off = false;
  M = await start(); globalThis.__meta.clear(); clear(); p = await open('mb:11265', { more: false, for: 500 }); same('a list that opens a work for something else asks no database', side(), 0); for (const h of Object.keys(S.mode)) delete S.mode[h];

  { // MangaDex answers a name with the work and with a fan's explicit one-shot of the same name.
    M = await start(); globalThis.__meta.clear(); clear(); M.setMangaPrefs({ adult: false }); const tag = (name) => ({ id: name, type: 'tag', attributes: { name: { en: name }, group: 'format' } });
    const entry = (n, rating, by, o = {}) => ({ id: `00000000-0000-4000-8000-00000000000${n}`, type: 'manga', attributes: { title: { 'ja-ro': 'Buster Keel!' }, altTitles: [{ ja: 'BUSTER KEEL!' }], originalLanguage: 'ja', contentRating: rating, status: 'completed', year: 2008, tags: [], links: {}, ...o }, relationships: [{ id: `a${n}`, type: 'author', attributes: { name: by } }] });
    const list = [entry(1, 'safe', 'Sakamoto Kenshirou', { links: { al: '41027' } }), entry(2, 'pornographic', 'Somebody Else', { year: 2010, tags: [tag('Doujinshi'), tag('Oneshot')] })];
    S.mode['api.mangadex.org'] = (u) => (u.pathname === '/manga' ? json({ result: 'ok', data: list, total: 2 }) : null); S.mode['graphql.anilist.co'] = () => json({ data: { Page: { media: [D.keel.al] } } });
    p = await open('al:41027', { more: false, for: 50 }); const w = p.last.work; same('a fan\'s explicit one-shot of the same name: the original stays with 18+ off', [w.ids.md, !!w.adult, M.mayShow({ ...w, mine: true }, 'library')], [[list[0].id], false, true]);
    same('… and the one-shot itself is known to be for adults', M.mayShow({ key: `md:${list[1].id}`, ids: { md: [list[1].id] }, titles: [], editions: [], sourceRefs: [] }, 'library'), false); p.stop.abort(); for (const h of Object.keys(S.mode)) delete S.mode[h];
  }

  /* ---------- what they say of its age ---------- */
  const says = (name, facts) => { const x = pool(lantern(), facts); return { adult: !!x.work()?.adult, off: M.shown(x.p.works(), 'browse').length, name }; }; M.setMangaPrefs({ adult: false }); const kn = M.knownOf(pool(lantern()).work(), [lantern()]);
  const mu = (genres) => M.muFacts(M.muSmall({ series_id: 72792030757, title: '紙灯籠の町', authors: [{ name: '霧島紙子' }], type: 'Manga', year: '2013', genres: genres.map((genre) => ({ genre })) }), kn), kt = (ageRating) => ({ id: '5', names: ['紙灯籠の町'], age: ageRating }), bg = (o) => M.bgFacts({ x: M.bgSmall(bgm(901, '紙灯籠の町', { series: true, volumes: 8, date: '2014-02-07', ...o })), books: [] }, kn);
  same('for adults by its genre, by a mark, by «nsfw», by its readers: the stricter word wins and it is gone while they are off', [says('mu', mu(['Drama', 'Hentai'])), says('kt', M.ktFacts(kt('R18'), kn)), says('bg', bg({ nsfw: true })), says('bg', bg({ tags: ['R18'] }))].map((x) => [x.adult, x.off]), [[true, 0], [true, 0], [true, 0], [true, 0]]);
  same('nothing said, or «for everybody»: nothing is changed', [says('mu', mu(['Drama'])), says('kt', M.ktFacts(kt('G'), kn)), says('bg', bg({}))].map((x) => [x.adult, x.off]), [[false, 1], [false, 1], [false, 1]]);
  ok('… and none of them ever says that a work is not for adults', [mu(['Drama']), M.ktFacts(kt('G'), kn), bg({})].every((f) => f.adult === undefined && f.rating === undefined), [mu(['Drama'])]);
  { const x = pool(lantern({ f: { adult: true, rating: 'explicit' } })); M.setMangaPrefs({ adult: true }); x.p.add(mu(['Hentai', 'Lolicon'])); same('what makes it one that is never shown is heard, from any of them, whatever is on', M.shown(x.p.works(), 'browse').length, 0); M.setMangaPrefs({ adult: false }); }

  /* ---------- the switch, and the way out ---------- */
  M.setMangaPrefs({ dataOff: ['mu', 'bg'] }); same('switched off: not asked for a cover either', [M.coverAskers({ ids: { al: 1 } }).map(([id]) => id).join(), (await M.moreCovers(l.work(), new Set(), {})).length], ['kt,mal', 0]); M.setMangaPrefs({ dataOff: [] });
  { const all = [], walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (/\.ts$/.test(e.name)) all.push([e.name, fs.readFileSync(f, 'utf8')]); } }; walk(path.join(SRC, '..'));
    const who = (re, own) => all.filter(([n, s]) => n !== own && re.test(s)).map(([n]) => n).sort(); same('Bangumi and the Media Arts Database can each be taken out by a file and a line: nobody else names them', [who(/\/bangumi'/, 'bangumi.ts'), who(/\/mediaarts'/, 'mediaarts.ts'), who(/\bBANGUMI\b/, 'bangumi.ts'), who(/\bMEDIA_ARTS\b/, 'mediaarts.ts')], [['moreVoices.ts'], ['moreVoices.ts'], ['moreVoices.ts'], ['moreVoices.ts']]); }
  same('five of them, each with a switch', [M.DATABASES.map((d) => d.id).join(), M.DATABASES.every((d) => M.dataOn(d.id))], ['mu,kt,wd,bg,ma', true]);
  console.log(fails ? `\n${fails} failed` : '\nall passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
