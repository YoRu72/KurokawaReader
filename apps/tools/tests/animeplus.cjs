// The extra information of an anime (src/anime/info): openings and endings, recommended releases, Arabic titles, the film
// database's texts, the stand-in for episodes, and who wins when several know the same thing. Plain node, every answer
// from here — nothing leaves this machine; the shows, songs, names, hashes and texts are made up (the table of Arabic
// titles is the app's own). Checked: every version of a song read for an episode; no clip ever asked for; the other
// site's number when the first finds nothing; spoilers and what is for adults; a release marked by its hash alone, a
// batch still a batch, one nobody seeds never first; a silent service costs the release search nothing; Persian refused;
// a show found by its Arabic name; the folder of a show the same after the language is switched; episodes matched by the
// day they aired, or not at all; no key, or English: nothing asked; the stand-in only when it is needed; each kind off.
const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 900)); if (!c) fails++; };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b); const nap = (ms) => new Promise((r) => setTimeout(r, ms)); const DAY = 86400000;
const STUBS = {
  db: `const s = globalThis.__store; export const openMeta = async () => ({ transaction: () => ({ objectStore: () => ({ getAllKeys: () => { const q = {}; q.result = [...s.keys()]; setTimeout(() => q.onsuccess(), 0); return q; } }) }) });
    export const db = { getMeta: async (k) => (s.has(k) ? JSON.parse(s.get(k)) : undefined), setMeta: async (k, v) => { s.set(k, JSON.stringify(v)); }, deleteMeta: async (k) => { s.delete(k); } };`,
  http: `export const request = (u, i) => globalThis.__net(u, i || {}); export const header = (r, n) => r.headers && r.headers[n]; export const addonFetch = () => { throw new Error('no add-ons here'); };`,
  settings: `const s = globalThis.__settings; export const getSettings = () => s; export const updateSettings = (p) => Object.assign(s, p);`,
  i18n: `export const getLang = () => globalThis.__lang; export const t = (k) => k; export const localDigits = String; export const dateLocale = () => 'en', countEpisodes = String, countDays = String, countHours = String, countMinutes = String;`,
  'tv/tvCache': `export const once = (_k, f) => f(); export const scaled = (n) => n;`,
  anilist: `export const idsOf = async () => ({}); export const media = async (id) => globalThis.__shows[id]; export const titlesOf = (a) => [a.title]; export const user = () => null; export const episodeArt = async () => new Map();`,
  'anime/library': `export const list = async () => [];`,
  siteFault: `export const siteFault = async (_r, _u, other) => new Error(other);`,
};
const REAL = /^(releases\/(ahead|favourites|groups|ofTitle)|anime\/(info\/.*|providers|anitomy|rateQueue|arTitles\.json)|util\/arNorm|tv\/tmdb|downloads\/(layoutRuntime|layout)|views\/anime|streams\/(bluray|batch))$/;
const plugin = { name: 'stubs', setup(b) {
  // (A module neither under test nor listed answers every name with a thing that does nothing.)
  b.onResolve({ filter: /^\.\.?\// }, (a) => { const rel = path.relative(SRC, path.resolve(a.resolveDir, a.path)).replace(/\\/g, '/').replace(/\.ts$/, ''); return STUBS[rel] !== undefined ? { path: rel, namespace: 'stub' } : REAL.test(rel) || a.kind === 'entry-point' ? undefined : { path: rel, namespace: 'none' }; });
  b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'js' }));
  b.onLoad({ filter: /.*/, namespace: 'none' }, () => ({ contents: 'const f = () => f; module.exports = new Proxy(f, { get: (_t, k) => (k === "__esModule" ? true : k === Symbol.toPrimitive ? () => "" : k === "then" ? undefined : module.exports), apply: () => module.exports });', loader: 'js' }));
} };
globalThis.__store = new Map(); globalThis.__lang = 'en'; globalThis.__settings = { addons: [], animeTitleLang: 'preferred', downloadDir: '/media/x' }; globalThis.__shows = {};
globalThis.IDBKeyRange = { bound: () => null }; const ls = {}; globalThis.localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } }; globalThis.window ??= globalThis; globalThis.addEventListener ??= () => undefined;
let net = {}; let asked = []; const json = (x, status = 200, headers = {}) => ({ status, headers, body: typeof x === 'string' ? x : JSON.stringify(x) });
globalThis.__net = async (u, i) => { asked.push({ u, ...i }); const f = net[new URL(u).host]; await nap(2); const r = typeof f === 'function' ? f(u, i) : f; if (!r) throw new Error('no route'); return r; };
const count = (h) => asked.filter((x) => new URL(x.u).host === h).length;
const Z = 'api.ani.zip', A = 'arm.haglund.dev', T = 'rs.animethemes.moe', X = 'seadex.moe', K = 'kitsu.app', M = 'api.themoviedb.org';

const theme = (type, sequence, song, entries, by = ['Aoi Band'], group = null) => ({ type, sequence, group, entries: entries.map(([episodes, spoiler = false, nsfw = false]) => ({ episodes, spoiler, nsfw })), song: { title: { romaji: song, native: null }, staff: by.map((main) => ({ role: 'Performance', as: null, relevance: 1, artist: { name: { main } } })) } });
const SONGS = [theme('OP', 1, 'First Light', [['1-16']]), theme('ED', 1, 'Long Way', [['1-14, 16'], ['17-27'], ['28', true]]), theme('ED', null, 'Small Star', [['1']], ['Mio'], { name: 'TV Version', slug: 'TV' }), theme('OP', 2, 'Spring Road', [['17-28']], ['Kaze', 'Umi']), theme('OP', 1, 'First Light (EN)', [['1-16']], ['Someone'], { name: 'English Version', slug: 'EN' }), theme('IN', 1, 'Inside', [['9']]), theme('ED', 3, 'For Adults', [['5', false, true]])];
const themes = (xs) => json({ data: { filterAnimeByExternalSite: xs ? [{ themes: xs }] : [] } });
const H = (c) => c.repeat(40).slice(0, 40);
const day = (n, from = '2020-01-04') => new Date(Date.parse(from) + n * DAY).toISOString().slice(0, 10);
const zip = (n, o = {}) => json({ titles: { en: 'Seed of Stars' }, mappings: { kitsu_id: 22, mal_id: 33, anidb_id: 11, themoviedb_id: 900, imdb_id: 'tt0000055' }, episodes: Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, { title: { en: `Title ${'abcdefghijklmnopqrstuvwxyz'[i % 26]}${i}`, ja: '' }, airdate: day(i * 7), overview: 'English words.' }])), ...o });

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-animeplus-')); const out = path.join(dir, 'm.cjs');
  await esb.build({ stdin: { contents: `export * as I from './anime/info/index'; export * as TH from './anime/info/animethemes'; export * as SD from './anime/info/seadex'; export * as KI from './anime/info/kitsu'; export * as TM from './anime/info/tmdb'; export * as AR from './anime/info/titles'; export * as G from './anime/info/merge'; export * as S from './anime/info/store'; export * as P from './anime/providers'; export * as B from './streams/batch'; export * as L from './downloads/layoutRuntime'; export { titleOf } from './views/anime';`, resolveDir: SRC, loader: 'ts' }, bundle: true, platform: 'node', format: 'cjs', outfile: out, plugins: [plugin], logLevel: 'error', loader: { '.css': 'text' } });
  const { I, TH, SD, KI, TM, AR, G, S, P, B, L, titleOf } = require(out);

  // ---- openings and endings
  net = { [T]: themes(SONGS), [Z]: zip(28), [A]: json({ kitsu: 22, myanimelist: 33, anidb: 11, imdb: 'tt0000055', themoviedb: 900 }) };
  const xs = await I.themesOf(1); const at = (n) => TH.themesAt(TH.allowed(xs, false), n).map((o) => o.x.song + (o.s ? '!' : '')).join(', ');
  ok('songs, singers, episodes; no insert song', xs.length === 6 && eq(xs[3].by, ['Kaze', 'Umi']) && xs[1].e.length === 3, xs);
  ok('an episode\'s own: every version of a song read, the spoiler marked, no dub\'s', at(16) === 'First Light, Long Way' && at(17) === 'Spring Road, Long Way' && at(1) === 'First Light, Long Way, Small Star' && at(28) === 'Spring Road, Long Way!' && at(15) === 'First Light', [at(1), at(15), at(16), at(17), at(28)]);
  ok('what is for adults only while those are on', at(5) === 'First Light, Long Way' && TH.themesAt(TH.allowed(xs, true), 5).length === 3, at(5));
  ok('spans: joined where they touch, an open end, words that are no number', eq(TH.joined(['1-14, 16', '15', '17-27']), [[1, 27]]) && eq(TH.spans('1-47, 1000'), [[1, 47], [1000, 1000]]) && TH.spans('17-')[0][1] === Infinity && !TH.spans('Movie').length);
  ok('no clip is asked for', !/video|audio|link/i.test(TH.QUERY) && asked.filter((x) => x.u.includes(T)).every((x) => x.method === 'POST' && !/video|audio/.test(x.body)));
  await I.themesOf(1); ok('kept: asked once', count(T) === 1);
  asked = []; await I.infoOf(2); net[T] = (_u, i) => (JSON.parse(i.body).variables.site === 'MAL' ? themes(SONGS.slice(0, 1)) : themes(null)); const byMal = await I.themesOf(2);
  ok('none under the first number: the other site\'s', byMal.length === 1 && eq(asked.filter((x) => x.u.includes(T)).map((x) => JSON.parse(x.body).variables), [{ site: 'ANILIST', ids: [2] }, { site: 'MAL', ids: [33] }]), byMal);
  net[T] = themes(null); ok('none at all: an empty list, held three days', eq(await I.themesOf(3), []) && TH.animethemes.fresh({ at: 0, themes: [] }, 2 * DAY) && !TH.animethemes.fresh({ at: 0, themes: [] }, 4 * DAY) && TH.animethemes.fresh({ at: 0, themes: xs }, 50 * DAY) && !TH.animethemes.fresh({ at: 0, themes: xs }, 8 * DAY, { airing: true }));
  net[T] = json('x', 503); ok('down: null, nothing thrown', (await I.themesOf(4)) === null);

  // ---- recommended releases
  net[X] = json({ items: [{ expand: { trs: [{ infoHash: H('a').toUpperCase(), isBest: true }, { infoHash: '<redacted>', isBest: true }, { infoHash: H('b'), isBest: false }, { isBest: true }] } }] });
  const picks = await I.picksOf(1); ok('hashes only, a private row left out', eq(picks, { [H('a')]: 'best', [H('b')]: 'alt' }), picks);
  const rel = (o) => ({ title: '[Group] Seed of Stars - 05 (1080p) [WEB].mkv', link: '', seeders: 40, leechers: 0, downloads: 0, size: 1e9, hash: H('c'), accuracy: 'high', provider: 'x', ...o });
  const plain = rel({}); const same = rel({ hash: '', link: `magnet:?xt=urn:btih:${H('a')}`, title: '[Best] Seed of Stars - 05 (1080p) [WEB].mkv' }); const alt = rel({ hash: H('b'), title: '[Alt] Seed of Stars - 05 (1080p) [WEB].mkv' }); const all = [plain, alt, same];
  ok('marked by the hash alone, once', P.markPicks(all, picks) && !plain.pick && same.pick === 'best' && alt.pick === 'alt' && !P.markPicks(all, picks) && !P.markPicks(all, null), all);
  const b32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; const small = [{ link: `magnet:?xt=urn:btih:${b32}&dn=x`, hash: '' }]; ok('the hash of a magnet in its short spelling too', P.markPicks(small, { '00443214c74254b635cf84653a56d7c675be77df': 'best' }), small);
  ok('a label of its own, and between equals it stands first', P.releaseTags(same).some((x) => x.id === 'pick') && P.releaseTags(alt).some((x) => x.id === 'pick-alt') && !P.releaseTags(plain).some((x) => /pick/.test(x.id)) && eq(P.rank(all, '1080').map((r) => r.pick ?? '-'), ['best', 'alt', '-']));
  const dead = rel({ hash: H('a'), pick: 'best', seeders: 0 }); ok('one nobody seeds is never the first pick', P.rank([dead, plain], '')[0] === plain && P.releaseScore(dead) === P.releaseScore({ ...dead, pick: undefined }));
  const far = rel({ seeders: 400 }), few = rel({ hash: H('a'), pick: 'best', seeders: 3 }); ok('nor does the mark outweigh the seeders, or the quality wanted', P.rank([few, far], '')[0] === far && P.rank([rel({ pick: 'best', resolution: '2160p' }), rel({ resolution: '1080p' })], '1080')[0].resolution === '1080p');
  const pack = rel({ hash: H('a'), type: 'batch', title: '[Best] Seed of Stars (BD 1080p) [Batch]' }); P.markPicks([pack], picks); ok('a marked batch is still a batch', pack.pick === 'best' && pack.type === 'batch' && B.isBatch(pack) && P.releaseTags(pack).some((x) => x.id === 'batch'));
  net[X] = json('x', 503); ok('down: no mark, no error', (await I.picksOf(9)) === null);

  // ---- Arabic titles
  asked = []; const none = {}; const title = (id, syn = []) => G.localTitle(none, 'ar', syn, [], AR.arabicTitle(id));
  ok('from the app\'s own table, with nothing asked', title(21) === 'ون بيس' && title(11061) === 'القناص' && title(1535) === 'مفكرة الموت' && asked.length === 0);
  ok('Persian refused, Arabic taken; a labelled title before the table, the table before another name', title(101922, ['شیطان کش', 'قاتل الشياطين']) !== 'شیطان کش' && G.localTitle(none, 'ar', ['شیطان کش', 'قاتل الشياطين']) === 'قاتل الشياطين' && G.localTitle(none, 'ar', [], [], 'شیطان کش') === undefined && G.localTitle({ ar: 'أول' }, 'ar', ['ثالث'], [], 'ثانٍ') === 'أول' && G.localTitle(none, 'ar', ['ثالث'], [], 'ثانٍ') === 'ثانٍ' && G.localTitle({ ar: '' }, 'ar', ['ثالث']) === 'ثالث');
  const table = JSON.parse(fs.readFileSync(path.join(SRC, 'anime', 'arTitles.json'), 'utf8')); ok('the table: its source and date, no Persian letter, no encyclopedia\'s brackets', /CC0/.test(table.from) && /^\d{4}-\d\d-\d\d$/.test(table.date) && Object.keys(table.t).length > 900 && !Object.values(table.t).some((v) => /[پچژگکیے]|\(أنمي/.test(v)));
  ok('a show found by its Arabic name, however it is written', AR.idsByArabic('القناص').includes(11061) && AR.idsByArabic('قناص').includes(11061) && AR.idsByArabic('ناروتو')[0] === 20 && AR.idsByArabic('مُفَكِّرَة الموت')[0] === 1535 && AR.idsByArabic('ا').length === 0 && AR.idsByArabic('naruto').length === 0, [AR.idsByArabic('القناص'), AR.idsByArabic('ناروتو').slice(0, 5)]);
  const gen = await import(path.join(__dirname, '..', '..', '..', 'scripts', 'anime-ar-titles.mjs')); ok('the maker of the table: what is wrong at its source put right', eq(gen.table({ results: { bindings: [['183423', 'ون بيس (الموسم 15)'], ['126642', 'الاعصار'], ['5', 'ثمن_الابتسامات'], ['6', 'هيفن فيل ll: لوسي']].map(([a, b]) => ({ al: { value: a }, ar: { value: b } })) } }, 'd').t, { 5: 'ثمن الابتسامات', 6: 'هيفن فيل II: لوسي', 126642: 'الإعصار' })); ok('the maker of the table: brackets, seasons, Persian, half Latin names', gen.clean('القناص (أنمي 1999)') === 'القناص' && gen.clean('أكاديمية بطلي (الموسم 2)') === 'أكاديمية بطلي (الموسم 2)' && gen.clean('شیطان کش') === null && gen.clean('Spy Family: عائلة') === null);
  // (One episode downloaded, then the app's language switched: the next goes to the same folder.)
  globalThis.__shows[21] = { id: 21, title: 'ONE PIECE', titleRomaji: 'ONE PIECE', synonyms: ['ون بيس'], seasonYear: 1999 }; const d1 = await L.dirForMeta({ anilistId: 21, episode: 1 }); globalThis.__lang = 'ar'; const d2 = await L.dirForMeta({ anilistId: 21, episode: 2 });
  ok('the folder of a show is the same in every language', !!d1 && /ONE PIECE/.test(d1) && d1 === d2 && titleOf(globalThis.__shows[21]) === 'ONE PIECE', [d1, d2]);

  // ---- the film database's texts
  const own = (n, from) => Array.from({ length: n }, (_, i) => [i + 1, day(i * 7, from)]); const their = (n, from, shift = 0) => Array.from({ length: n }, (_, i) => ({ air_date: day(i * 7 + shift, from), episode_number: i + 13 }));
  const moved = TM.byDate(own(12), their(12)); ok('a season counted twelve further lands on the right rows, also a day off', moved.size === 12 && moved.get(1).episode_number === 13 && TM.byDate(own(12), their(12, undefined, 1)).get(12).episode_number === 24);
  ok('other days: refused; less than eight in ten: refused', TM.byDate(own(12), their(12, '2024-05-01')) === null && TM.byDate(own(12), their(9)) === null && TM.byDate(own(10), their(8)).size === 8);
  const daily = Array.from({ length: 10 }, (_, i) => [i + 1, day(i)]); const later = daily.map(([n], i) => ({ air_date: day(i + 1), episode_number: n })); ok('a daily show a day off is not paired with its neighbours; two of one day in their order', [...TM.byDate(daily, later)].every(([n, e]) => e.episode_number === n) && TM.byDate([[1, day(0)], [2, day(0)]], [{ air_date: day(0), episode_number: 1 }, { air_date: day(0), episode_number: 2 }]).get(2).episode_number === 2);
  const show = (o = {}) => ({ overview: 'قصة العمل كله.', first_air_date: '2019-01-01', genres: [{ id: 16 }], seasons: [{ season_number: 0, air_date: '2018-01-01' }, { season_number: 1, air_date: '2019-01-05' }, { season_number: 2, air_date: '2020-01-04' }], ...o });
  const season2 = { season_number: 2, overview: 'قصة الموسم الثاني.', episodes: Array.from({ length: 12 }, (_, i) => ({ air_date: day(i * 7), episode_number: i + 1, name: i ? `الحلقة ${i + 1}` : 'بداية الطريق', overview: i ? '' : 'ملخص الأولى.', still_path: '/s.jpg' })) };
  net[Z] = (u) => zip(12, { mappings: { kitsu_id: 22, themoviedb_id: 900 + Number(/id=(\d+)/.exec(u)[1]) } }); net[M] = (u) => (u.includes('append_to_response') ? json({ ...show(), 'season/2': season2 }) : json(show())); const hint = { kind: 'tv', year: 2020, airing: false, aired: 12 };
  const see = async (id, h = hint) => { let got = null; const off = I.onInfo(id, (i) => { got = i; }); await I.infoOf(id, h); await nap(60); off(); return got ?? I.heldInfo(id); };
  asked = []; await see(100); ok('no key: nothing asked', count(M) === 0); globalThis.__settings.pluginTmdbKey = 'k'; globalThis.__lang = 'en'; await see(100); ok('in English: nothing asked', count(M) === 0);
  globalThis.__lang = 'ar'; const ar = await see(100); const e1 = ar.eps.get(1), e2 = ar.eps.get(2);
  ok('the season that holds the days, its words in the app\'s language', count(M) === 2 && asked.some((x) => /season%2F2/.test(x.u) && !/season%2F0/.test(x.u)) && G.localAbout(ar, 'ar') === 'قصة الموسم الثاني.' && G.epTitle(e1.t, 'ar') === 'بداية الطريق' && G.epSummary(e1, 'ar') === 'ملخص الأولى.', [asked.map((x) => x.u), ar.about, e1]);
  ok('an empty text keeps the English, a title that only says the number too', G.epSummary(e2, 'ar') === 'English words.' && G.epTitle(e2.t, 'ar') === 'Title b1' && !e2.o && !!e2.img2, e2);
  // (Asked while the episode host was away: its summary, but no day to match an episode by.)
  await S.write(104, 'anizip', { at: Date.now(), ids: { tmdb: 990 }, eps: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, { air: day(i * 7) }])) }); await S.write(104, 'tmdb', { at: Date.now() - 1000, lang: 'ar', eps: {}, about: { ar: 'قصة العمل كله.' } });
  asked = []; await see(104); const again = await see(104); const n4 = count(M); ok('its words of the episodes are asked for once their days are known, and then kept', n4 > 0 && G.epTitle(again.eps.get(1).t, 'ar') === 'بداية الطريق', [n4, again.eps.get(1)]); await see(104); ok('… and not again after that', count(M) === n4, count(M));
  net[M] = json({ ...show({ genres: [{ id: 18 }] }) }); ok('not an animated show: nothing taken', !G.localAbout(await see(101), 'ar')); net[M] = json(show({ overview: 'English only.', seasons: [] })); ok('English given for the missing Arabic is not taken for Arabic', G.localAbout(await see(102), 'ar') === undefined);
  globalThis.__settings.animeInfoOff = ['local']; asked = []; await see(103); ok('that kind off: nothing asked', count(M) === 0); globalThis.__settings.animeInfoOff = undefined; globalThis.__settings.pluginTmdbKey = '';

  // ---- the stand-in, and the second mark
  const kEps = (from, n, count_) => json({ meta: { count: count_ }, data: Array.from({ length: n }, (_, i) => ({ attributes: { number: from + i, titles: { en_us: `Stand-in ${from + i}x` }, canonicalTitle: 'c', airdate: day(i), length: 24, thumbnail: { medium: `https://k.test/${from + i}.jpg` } } })) });
  net[K] = (u) => (u.includes('/episodes') ? kEps(Number(/offset%5D=(\d+)/.exec(u)[1]) + 1, 20, 28) : json({ data: { attributes: { averageRating: '88.87' } } })); asked = [];
  await see(110); ok('the episode host fine: the stand-in is not asked', count(K) === 0); net[Z] = json('x', 404); const st = await see(111);
  ok('none there: its titles and pictures, page by page', count(K) === 2 && st.eps.size === 40 && G.epTitle(st.eps.get(1).t, 'ar') === 'Stand-in 1x' && st.eps.get(1).img2 === 'https://k.test/1.jpg' && !st.eps.get(1).img, [count(K), st.eps.get(1)]);
  { await S.write(115, 'arm', { at: Date.now(), ids: { kitsu: 22 } }); const three = (down) => async (u, read) => { const from = Number(/offset%5D=(\d+)/.exec(u)[1]); if (down && from === 20) throw new Error('HTTP 500'); return read(kEps(from + 1, 20, 60).body); };
    const gap = await KI.kitsu.load(115, three(true)), full = await KI.kitsu.load(115, three(false)); ok('a page of them that failed: the others shown, and asked for again the next time', Object.keys(gap.eps).length === 40 && !KI.kitsu.fresh({ at: Date.now(), ...gap }, Date.now()) && Object.keys(full.eps).length === 60 && KI.kitsu.fresh({ at: Date.now(), ...full }, Date.now()), [Object.keys(gap.eps).length, gap.stale, full.stale]); }
  asked = []; await see(112, { kind: 'tv', airing: true, aired: 0 }); ok('nothing out yet: nothing to stand in for', count(K) === 0);
  asked = []; ok('the other catalogue\'s mark, asked once', (await I.scoreOf(113)) === 89 && (await I.scoreOf(113)) === 89 && count(K) === 1); net[K] = json('x', 500); ok('down: none', (await I.scoreOf(114)) === null);
  globalThis.__settings.animeInfoOff = ['themes', 'best', 'score']; asked = []; ok('a kind switched off is not asked for, nor what is kept shown', (await I.themesOf(1)) === null && (await I.picksOf(1)) === null && (await I.scoreOf(113)) === null && asked.length === 0); globalThis.__settings.animeInfoOff = undefined;

  // ---- who wins, field by field
  const rec = (z, m, k) => G.merged({ v: 1, id: 1, by: { anizip: { at: 1, eps: { 1: z } }, tmdb: { at: 1, lang: 'ar', eps: { 1: m } }, kitsu: { at: 1, eps: { 1: k } } } }).eps.get(1);
  const Zz = { t: { en: 'Z en', ar: 'أ', x: 'Z x' }, img: 'z.jpg', ov: 'Z ov', rate: 8, rt: 24, air: '2020-01-01' }, Mm = { t: { ar: 'م' }, img: 'm.jpg', o: { ar: 'م نص' } }, Kk = { t: { k: 'K en', x: 'K x' }, img: 'k.jpg', ov: 'K ov', rt: 23, air: '2020-01-02', rate: 3 };
  for (const [what, z, want] of [
    ['everything there: the episode host', Zz, ['أ', 'z.jpg', 'm.jpg', 'م نص', 24, 8]],
    ['no title in the language: the film database\'s', { ...Zz, t: { en: 'Z en' } }, ['م', 'z.jpg', 'm.jpg', 'م نص', 24, 8]],
    ['empty strings never win', { ...Zz, t: { ar: '', en: '' }, img: '', rt: undefined }, ['م', undefined, 'm.jpg', 'م نص', undefined, 8]],
    ['Persian never wins', { ...Zz, t: { ar: 'شیطان', en: 'Z en' } }, ['م', 'z.jpg', 'm.jpg', 'م نص', 24, 8]],
    ['a mark only from the episode host', { t: { en: 'Z en' } }, ['م', undefined, 'm.jpg', 'م نص', 23, undefined]],
  ]) { const e = rec(z, Mm, Kk); const got = [G.epTitle(e.t, 'ar'), e.img, e.img2, G.epSummary(e, 'ar'), e.rt, e.rate]; ok(`who wins — ${what}`, eq(got.map((x) => x ?? null), want.map((x) => x ?? null)), got); }
  const k1 = rec({}, {}, Kk); ok('who wins — the streaming site\'s title before the stand-in\'s, that before the romanised', G.epTitle(k1.t, 'en', 'Stream') === 'Stream' && G.epTitle(k1.t, 'en') === 'K en' && G.epTitle({ x: 'only' }, 'en') === 'only' && k1.img2 === 'k.jpg' && k1.ov === 'K ov', k1);
  ok('nothing of it in localStorage', !Object.keys(ls).some((k) => /ainfo|theme|seadex/.test(k)), Object.keys(ls)); await S.stored();
  fs.rmSync(dir, { recursive: true, force: true }); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
