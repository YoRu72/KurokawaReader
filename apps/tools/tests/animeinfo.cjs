// What the app knows of an anime beyond AniList (src/anime/info): the one record per show. Plain node, every answer from
// here — nothing leaves this machine; the shows, ids and texts are made up. Checked: two callers ask once; the id that
// comes as text; back-ticks, empty «Episode 5» titles and «Source:» lines; which language a title is taken in (Arabic,
// never Persian); a failure is not remembered (503, then 200) and an answer already kept outlives it; «slow down» holds
// its own host only; a host down three times is left alone; nothing asked without a way to ask; the old store taken over
// (and an empty or damaged one accepted); the limit in bytes lets the show opened longest ago go; cleared as a whole; the
// subtitles' numbering, ids and air date come from the same answer.
const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const STUBS = {
  db: `const s = globalThis.__store; export const STAMPED = []; export const openMeta = async () => ({ transaction: () => ({ objectStore: () => ({ getAllKeys: () => { const q = {}; q.result = [...s.keys()].filter((k) => k.startsWith('ainfo:')); setTimeout(() => q.onsuccess(), 0); return q; } }) }) });
    export const db = { getMeta: async (k) => (s.has(k) ? JSON.parse(s.get(k)) : undefined), setMeta: async (k, v) => { if (globalThis.__hang) await new Promise(() => {}); s.set(k, JSON.stringify(v)); }, deleteMeta: async (k) => { s.delete(k); } };`,
  http: `export const request = (u, i) => globalThis.__net(u, i || {}); export const header = (r, n) => r.headers && r.headers[n];`,
  settings: `const s = { addons: [] }; export const getSettings = () => s; export const updateSettings = (p) => Object.assign(s, p);`, i18n: `export const getLang = () => 'en'; export const t = (k) => k;`, 'storage/metaTrim': `export const maybeTrim = () => undefined;`,
  anilist: `export const idsOf = (id) => globalThis.__info.idsFor(id);`, 'anime/covers': `export const coverOf = (a) => a.cover;`,
};
const stubs = { name: 'stubs', setup(b) {
  b.onResolve({ filter: /^\.\.?\// }, (a) => { const rel = path.relative(SRC, path.resolve(a.resolveDir, a.path)).replace(/\\/g, '/').replace(/\.ts$/, ''); return STUBS[rel] !== undefined ? { path: rel, namespace: 'stub' } : undefined; });
  b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'js' }));
} };
globalThis.__store = new Map(); globalThis.IDBKeyRange = { bound: () => null }; const ls = {}; globalThis.localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } };
// (Time moved by the test; the timers stay real.)
let skew = 0; const realNow = Date.now.bind(Date); Date.now = () => realNow() + skew; const DAY = 86400000;
const nap = (ms) => new Promise((r) => setTimeout(r, ms));

const answer = (o = {}) => ({ titles: { 'x-jat': 'Hoshi no Tane', en: 'Seed of Stars', ar: 'بذرة النجوم', ja: '星の種', 'zh-Hant': '星之種' }, images: [{ coverType: 'Banner', url: 'https://artworks.thetvdb.com/banners/blank/1.jpg' }, { coverType: 'Poster', url: 'https://artworks.thetvdb.com/banners/v4/series/1/posters/abc12.jpg' }, { coverType: 'Fanart', url: 'https://artworks.thetvdb.com/banners/v4/series/1/backgrounds/abc34.jpg' }, { coverType: 'Clearlogo', url: 'https://artworks.thetvdb.com/logo.png' }],
  mappings: { anidb_id: 11, kitsu_id: 22, mal_id: 33, thetvdb_id: 44, imdb_id: 'tt0000055', themoviedb_id: '209867', livechart_id: 66 },
  episodes: { 1: { title: { en: 'The Journey`s End', ja: '旅の終わり', ar: 'نهاية الرحلة' }, image: 'https://pics.test/1.jpg', rating: '8.13', runtime: 24, seasonNumber: 2, episodeNumber: 7, absoluteEpisodeNumber: 19, airdate: '2020-01-03', airDateUtc: '2020-01-03T14:00:00Z', summary: 'A walk home`s start. See https://anidb.net/ch1 [Mio].\nSource: Somewhere' },
    2: { title: { en: 'Episode 2', 'x-jat': 'Kaze no Uta', ja: '第2話' }, airdate: '2020-01-10' }, S1: { title: { en: 'A Small Extra' }, length: 3, airdate: '2020-02-01' }, S2: { title: { en: 'Episode S2' } }, O1: { title: { en: 'Opening' } } }, ...o });
let net = {}; const asked = [];
globalThis.__net = async (u) => { asked.push(u); const host = new URL(u).host; const f = net[host]; await nap(3); const r = typeof f === 'function' ? f(u) : f; if (!r) throw new Error('no route'); return r; };
const json = (x, status = 200, headers = {}) => ({ status, body: typeof x === 'string' ? x : JSON.stringify(x), headers });
const Z = 'api.ani.zip', A = 'arm.haglund.dev'; const count = (h) => asked.filter((u) => new URL(u).host === h).length;

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-animeinfo-')); const out = path.join(dir, 'm.cjs');
  await esb.build({ stdin: { contents: `export * as I from './anime/info/index'; export * as S from './anime/info/store'; export * as R from './anime/info/run'; export * as Z from './anime/info/anizip'; export * as M from './anime/info/merge'; export * as L from './subs/lookup';`, resolveDir: SRC, loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', outfile: out, plugins: [stubs], logLevel: 'error' });
  // The old store first: it is taken over at the first question of the session.
  ls['kt.anime.epart'] = JSON.stringify({ 7: { at: realNow() - 3 * DAY, eps: { 1: { image: 'https://old.test/1.jpg', title: 'Old One', absolute: 13 } } }, 8: { at: 1, eps: {} } });
  const { I, S, R, Z: P, M, L } = require(out); globalThis.__info = I;

  net = { [Z]: json('gone', 503) };
  const old = await I.infoOf(7); ok('the old store is taken over and shown while the host is down', old.eps.get(1)?.t?.en === 'Old One' && old.eps.get(1).abs === 13 && ls['kt.anime.epart'] === undefined, [...old.eps]);
  await nap(30); net[Z] = json(answer()); let told = 0; const off = I.onInfo(7, () => { told++; });
  await I.infoOf(7); await nap(40); ok('and asked for again behind it: whoever shows it is told', told === 1 && (await I.infoOf(7)).eps.get(1).t.en === 'The Journey\'s End', told); off();
  ls['kt.anime.epart'] = '{broken'; ok('a damaged old store is dropped quietly', (await S.takeOld()) === 0 && ls['kt.anime.epart'] === undefined); ls['kt.anime.epart'] = '{}'; ok('an empty one too', (await S.takeOld()) === 0);

  asked.length = 0; const [x, y] = await Promise.all([I.infoOf(21), I.infoOf(21)]);
  ok('two callers, one request', count(Z) === 1 && x.eps.size === 2 && y.eps.size === 2, asked);
  ok('ids, the one written as text too', x.ids.tmdb === 209867 && x.ids.tvdb === 44 && x.ids.imdb === 'tt0000055', x.ids);
  ok('back-ticks, the empty title, the «Source» line and links put right', x.eps.get(1).t.en === 'The Journey\'s End' && x.eps.get(2).t.en === undefined && x.eps.get(2).t.ja === undefined && x.eps.get(1).ov === 'A walk home\'s start. See Mio.', [...x.eps]);
  ok('the episode\'s mark, specials apart (one with only a number left out), no opening', x.eps.get(1).rate === 8.1 && x.specials.length === 1 && x.specials[0][1].t.en === 'A Small Extra', x.specials);
  ok('pictures: a poster and a wide one, with small copies; no blank, no logo', x.pics.length === 2 && x.pics[0].small.endsWith('abc12_t.jpg') && x.pics[1].kind === 'wide', x.pics);
  const e1 = x.eps.get(1).t, e2 = x.eps.get(2).t;
  ok('an episode\'s title: the app\'s language, else English, else the stream\'s, else romanised', M.epTitle(e1, 'ar') === 'نهاية الرحلة' && M.epTitle(e1, 'ko') === 'The Journey\'s End' && M.epTitle(e2, 'ar', 'Wind Song') === 'Wind Song' && M.epTitle(e2, 'ar') === 'Kaze no Uta' && M.epTitle(undefined, 'en') === undefined);
  ok('a show\'s second title: labelled, else an Arabic synonym, never a Persian one, nothing twice, none in English', M.localTitle(x.titles, 'ar') === 'بذرة النجوم' && M.localTitle({}, 'ar', ['دانه ستارگان پاک', 'بذرة']) === 'بذرة' && M.localTitle({}, 'ar', ['ستاره‌ی من']) === undefined && M.localTitle(x.titles, 'ja', [], ['星の種']) === undefined && M.localTitle(x.titles, 'zh') === '星之種' && M.localTitle(x.titles, 'en') === undefined);

  asked.length = 0; const card = { kind: 'anime', title: 'x', titles: [], ids: { anilist: 21 } }; await L.enrich(card);
  ok('the subtitles\' ids, numbering and air date from the same answer: nothing asked', asked.length === 0 && card.ids.tvdb === 44 && card.epMap[1].s === 2 && card.epMap[1].e === 7 && (await L.airDate(card, undefined, 1)) === '2020-01-03T14:00:00Z' && asked.length === 0, [asked, card]);

  asked.length = 0; net = { [Z]: json('x', 503), [A]: json({ anidb: 1, kitsu: 2, myanimelist: 3, imdb: null, themoviedb: 4 }) };
  const f = await I.infoOf(30); net[Z] = json(answer()); const g = await I.infoOf(30); ok('503, then 200 in the same session: not remembered as empty', f.eps.size === 0 && g.eps.size === 2 && count(Z) === 2);
  ok('ids asked of the id host once', (await I.idsFor(31)).tmdb === 4 && (await I.idsFor(31)).anidb === 1 && count(A) === 1, asked);
  net[Z] = json('"Not Found"', 404); asked.length = 0; await I.infoOf(32); await I.infoOf(32); ok('a show it does not know is asked once a day', count(Z) === 1);
  net[Z] = json(answer()); skew = 40 * DAY; asked.length = 0; const s1 = await I.infoOf(21); ok('past its date the kept answer is there at once', s1.eps.size === 2 && s1.at < Date.now() - 30 * DAY); let same = 0; const off1 = I.onInfo(21, () => { same++; }); await nap(40); off1(); ok('and refreshed once behind — nobody redrawn when nothing in it changed', count(Z) === 1 && same === 0, same);
  const Q = P.anizip; const now = Date.now(); const pt = (age, eps) => ({ at: now - age, eps });
  ok('how long it holds: a finished show a month, a running one a week, twice a day while the newest episode has no title', Q.fresh(pt(20 * DAY, { 1: { air: '2010-01-01', t: { en: 'a' }, img: 'b' } }), now, { aired: 1 }) && !Q.fresh(pt(8 * DAY, { 1: { t: { en: 'a' }, img: 'b' } }), now, { airing: true, aired: 1 }) && !Q.fresh(pt(DAY, { 5: { air: new Date(now - DAY).toISOString().slice(0, 10) } }), now, { aired: 5 }) && Q.fresh(pt(DAY / 4, { 5: {} }), now, { aired: 5 }));

  asked.length = 0; net = { [Z]: json('', 429, { 'retry-after': '1' }), [A]: json({ anidb: 5, kitsu: 6, myanimelist: 7, imdb: 'tt0000001' }) };
  const t0 = realNow(); const lim = await I.infoOf(40); const ids40 = await I.idsFor(40); ok('«slow down»: the page is not made to wait, and only that host is held', lim.eps.size === 0 && realNow() - t0 < 800 && ids40.anidb === 5 && R.hostState(Z).heldFor > 0 && R.hostState(A).heldFor === 0, [R.hostState(Z)]);
  let got = null; const off2 = I.onInfo(40, (i) => { got = i; }); net[Z] = json(answer()); await nap(1500); ok('asked again when the pause is over, and told', got?.eps.size === 2); off2();
  net[Z] = () => { throw new Error('refused'); }; for (const id of [50, 51, 52]) await I.infoOf(id); asked.length = 0; await I.infoOf(53); ok('three failures in a row: left alone', count(Z) === 0 && R.hostState(Z).coolFor > 9 * 60000);
  skew += 11 * 60000; net[Z] = json(answer()); ok('and asked again after ten minutes', (await I.infoOf(53)).eps.size === 2);
  asked.length = 0; ok('no way to ask, nothing asked', (await R.ask({ ...Q, url: () => null }, 9)) === null && asked.length === 0);

  // The limit, in bytes: a long show does not push the others out until there is no room; then the one opened longest ago goes.
  await S.forgetAll(); ok('cleared as a whole', [...globalThis.__store.keys()].length === 0 && (await S.usage()).n === 0);
  const big = (n, c) => ({ at: Date.now(), eps: Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, { t: { en: c.repeat(80) }, ov: c.repeat(300) }])) });
  await S.write(1, 'anizip', big(100, 'a'), 200000); skew += 1000; await S.write(2, 'anizip', big(100, 'b'), 200000); skew += 1000; await S.read(1); skew += 1000; await S.write(3, 'anizip', big(200, 'c'), 150000); await S.usage();
  const left = [...globalThis.__store.keys()].filter((k) => /\d$/.test(k)).sort(); ok('past the limit the show opened longest ago goes', left.join() === 'ainfo:1,ainfo:3' && (await S.usage()).bytes <= 150000, [left, await S.usage()]);
  await S.write(1, 'arm', { at: 1, ids: { anidb: 9 } }); const r1 = await S.read(1); ok('one service\'s answer never touches another\'s', !!r1.by.anizip && r1.by.arm.ids.anidb === 9);
  ok('nothing of it in localStorage', Object.keys(ls).filter((k) => k !== 'kt.anime.epart').length === 0, Object.keys(ls));
  net = { [Z]: json('x', 503), [A]: json({ anidb: 8, kitsu: 8, myanimelist: 8, imdb: 'tt0000008' }) }; const half = { kind: 'anime', title: 'x', titles: [], ids: { anilist: 70 } }; await L.enrich(half);
  ok('the episode host down: the subtitles\' numbering is not taken for known (and empty)', half.ids.imdb === 'tt0000008' && half.epMap === undefined, half);
  // (Last: from here the database never answers a write.)
  globalThis.__hang = true; net[Z] = json(answer()); const h1 = await Promise.race([I.infoOf(71), nap(1500)]); ok('a database that never answers holds neither the page nor the ids', h1?.eps.size === 2 && (await Promise.race([I.idsFor(72), nap(1500)]))?.anidb === 8, h1);
  fs.rmSync(dir, { recursive: true, force: true }); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
