// The new ideas' pure rules in node, made-up names only: the episodes on the device as one list (local/devEps.ts), the
// scene search (scenes/text.ts, cardDraw.ts), freeing space (local/removeEps.ts, lowSpace.ts), «Tonight», «Ready in my
// language», «Where was I», the manga card, the paste bar and the launcher's «Continue».
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 400)); if (!c) fails++; };
// (What the browser has, for the modules that read it when loaded.)
const store = new Map(); globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, String(v)), removeItem: (k) => void store.delete(k), key: (i) => [...store.keys()][i] ?? null, get length() { return store.size; } };
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.css': 'text', '.woff2': 'empty', '.ttf': 'empty', '.wasm': 'empty', '.png': 'empty', '.svg': 'empty' } }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
const dom = () => { const el = () => ({ dir: '', dataset: {}, style: { setProperty() {} }, classList: { contains: () => false, add() {}, remove() {}, toggle() {} }, append() {}, setAttribute() {}, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] });
  globalThis.document ??= { documentElement: el(), body: el(), head: el(), createElement: el, createElementNS: el, addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] };
  globalThis.window ??= globalThis; globalThis.location ??= { hash: '#/', href: 'http://x/#/' }; globalThis.history ??= { replaceState() {} }; globalThis.addEventListener ??= () => {}; globalThis.dispatchEvent ??= () => true; globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} }); };
(async () => {
  dom();
  /* ---- the list ---- */
  const D = await load('local/devEps.ts');
  const raw = [
    { path: 'C:\\V\\Invented Show - 02.mkv', name: 'Invented Show - 02.mkv', size: 200, at: 5, title: 'Invented Show', anilistId: 7, episode: 2, cover: 'c', task: 'a', file: 0 },
    { path: 'C:/V/Invented Show - 02.mkv', name: 'Invented Show - 02.mkv', size: 200, at: 5, title: 'Invented Show', episode: 2 },
    { path: 'C:/V/[Grp] Invented Show - 01.mkv', name: '[Grp] Invented Show - 01.mkv', size: 100, at: 3, title: 'Invented Show', episode: 1 },
    { path: '/s/Made Up S02E03.mkv', name: 'Made Up S02E03.mkv', size: 300, at: 4, title: 'Made Up', imdbId: 'tt9', season: 2, episode: 3 },
    { path: '/s/Film.mkv', name: 'Film.mkv', size: 900, at: 4, title: 'A Film', imdbId: 'tt5' },
    { path: '/s/Loose 01.mkv', name: 'Loose 01.mkv', size: 10, at: 4, title: 'Loose', episode: 1 }];
  const mem = { 'C:/V/[Grp] Invented Show - 01.mkv': { pos: 1400, duration: 1440, watched: true, at: 9 } };
  const list = D.assemble(raw, (e) => mem[e.path], (id, s, n) => id === 'tt9' && s === 2 && n === 3);
  ok('list: one row a file, the download over the folder', list.length === 5 && list.filter((e) => /02/.test(e.name))[0].task === 'a', list.map((e) => e.path));
  const one = list.find((e) => /01\.mkv/.test(e.name) && /Grp/.test(e.name));
  ok('list: a file beside it with the same name is the same show', one.show === 'anime:7' && one.title === 'Invented Show' && one.cover === 'c' && one.watched, one);
  ok('list: a series, a film and a loose file have their own kinds', ['tv:tt9', 'film:tt5'].every((s) => list.some((e) => e.show === s)) && list.some((e) => e.kind === 'other' && e.show.startsWith('n:loose')), list.map((e) => e.show));
  ok('list: an anime file named with a season is the same episode as its list has', D.assemble([{ ...raw[0], season: 2 }, { ...raw[3] }], () => undefined, () => false).map((e) => e.season ?? null).sort().join() === '2,' , D.assemble([{ ...raw[0], season: 2 }, { ...raw[3] }], () => undefined, () => false));
  { const { sweepable: w } = await load('local/removeEps.ts');
    ok('free up: one press never takes a video of one\'s own', w({ watched: true, kind: 'anime' }) && w({ watched: true, kind: 'film' }) && w({ watched: true, kind: 'other', task: 'a' }) && !w({ watched: true, kind: 'other' }) && !w({ watched: false, kind: 'anime' })); }
  ok('list: a series episode seen elsewhere is watched', list.find((e) => e.imdbId === 'tt9').watched);
  const shows = D.byShow(list); ok('shows: the biggest first, episodes in order, the watched share', shows[0].show === 'film:tt5' && shows.find((g) => g.anilistId === 7).eps.map((e) => e.episode).join() === '1,2' && shows.find((g) => g.anilistId === 7).watchedBytes === 100, shows.map((g) => [g.show, g.bytes]));
  /* ---- the scene search ---- */
  const S = await load('scenes/text.ts');
  const tr = S.trackOf([{ start: 1, end: 2, text: '{\\an8}I will never\\Ngive up!' }, { start: 1.1, end: 2.2, text: '{\\k20}I will never\\Ngive up!' }, { start: 3, end: 4, text: 'Give me the red' }, { start: 4.2, end: 5, text: 'lantern, please.' }, { start: 9, end: 10, text: 'x' }, { start: 20, end: 22, text: '<i>Forgive</i> me' }], 'en', 'en');
  const ar = S.trackOf([{ start: 1, end: 2.1, text: 'لن أَستسلِمَ أبدًا' }, { start: 20, end: 22, text: 'سامِحني' }], 'ar', 'ar');
  ok('track: tags taken out, a karaoke copy kept once, a lone letter dropped', tr.text.join('|') === 'I will never give up!|Give me the red|lantern, please.|Forgive me' && tr.at[1] === 2.2, tr);
  const eps = [{ id: 'e1', tracks: [tr, ar] }, { id: 'e2', tracks: [S.trackOf([{ start: 50, end: 52, text: 'NEVER say never' }], 'en', 'en')] }];
  let r = S.searchScenes(eps, 'give'); ok('search: a word of its own before a part of a word', r.length === 3 && r[r.length - 1].text === 'Forgive me' && r[0].id === 'e1', r);
  r = S.searchScenes(eps, 'أستسلم'); ok('search: Arabic without its vowels and hamza, the other language beside it', r.length === 1 && r[0].start === 1 && r[0].other === 'I will never give up!', r);
  r = S.searchScenes(eps, 'استسلم ابدا'); ok('search: plain alef finds it too', r.length === 1, r);
  r = S.searchScenes(eps, '"red lantern"'); ok('search: a quote over two lines, from the first', r.length === 1 && r[0].start === 3 && r[0].end === 5 && /red lantern/.test(r[0].text), r);
  { const q = S.parseQuery('give'); const by = new Map(eps.map((e) => [e.id, S.searchEp(e, q)])); ok('search: an episode at a time gives the same list', JSON.stringify(S.rankHits(eps, (id) => by.get(id))) === JSON.stringify(S.searchScenes(eps, 'give'))); }
  ok('search: every word must be there', S.searchScenes(eps, 'give lantern').length === 1 && S.searchScenes(eps, 'never lantern').length === 0, S.searchScenes(eps, 'give lantern'));
  ok('search: one letter asks nothing, one character of Japanese does', !S.askable(S.parseQuery('a')) && S.askable(S.parseQuery('猫')));
  ok('lit: the part found; an Arabic word whole', JSON.stringify(S.litParts('Forgive me', 'give')) === JSON.stringify([['For', false], ['give', true], [' me', false]]) && S.litParts('وَالمدينة هنا', 'مدينة')[0][1] === true, [S.litParts('Forgive me', 'give'), S.litParts('وَالمدينة هنا', 'مدينة')]);
  const [a, b] = S.clipRange(100, 101, 1440, 5); ok('clip: at least five seconds round the line, inside the video', b - a >= 5 && a < 100 && b > 101 && S.clipRange(1439, 1440, 1440, 5)[1] === 1440, [a, b]);
  { // Time: a season's worth of lines answered within a moment.
    const big = Array.from({ length: 60 }, (_, e) => ({ id: `b${e}`, tracks: [S.trackOf(Array.from({ length: 420 }, (__, i) => ({ start: i * 3, end: i * 3 + 2, text: `line ${i} of ${e} walking home again` })), 'en', 'en')] })); const t0 = performance.now(); S.searchScenes(big, 'walking 77'); ok('search: 25 000 lines in under 300 ms', performance.now() - t0 < 300, performance.now() - t0); }
  /* ---- the quote card ---- */
  const C = await load('scenes/cardDraw.ts'); const meas = (s) => [...s].length * 10;
  const w = C.wrapEven('one two three four five six seven', 200, meas); ok('card: lines no wider than the room, about even', w.every((l) => meas(l) <= 200) && w.length === 2 && Math.abs(w[0].length - w[1].length) < 7, w);
  ok('card: each text drawn the way it reads', C.wayOf('لم تنطفئ.') === 'rtl' && C.wayOf('«12» مدٌّ واحد') === 'rtl' && C.wayOf('The end. النهاية') === 'ltr' && C.wayOf('…') === 'ltr');
  ok('card: a script without spaces is broken where it must be', C.wrapEven('あ'.repeat(25), 100, meas).every((l) => meas(l) <= 100) && C.wrapEven('あ'.repeat(25), 100, meas).join('') === 'あ'.repeat(25));
  ok('card: its three sizes', C.cardSize('frame', 3840, 2160).w === 1920 && C.cardSize('square', 1, 1).h === 1080 && C.cardSize('story', 1, 1).h === 1920);
  /* ---- free up space ---- */
  const R = await load('local/removeEps.ts'); const T = [{ id: 'a', files: [{ index: 0, priority: 1 }, { index: 1, priority: 1 }, { index: 2, priority: 0 }] }, { id: 'b', files: [{ index: 0, priority: 1 }] }];
  const E = (task, file, p) => ({ task, file, path: p });
  let pl = R.removalPlan([E('a', 0, '/a0'), E('b', 0, '/b0'), E(undefined, undefined, '/loose'), E('gone', 0, '/g')], T);
  ok('removal: a torrent keeps its other episode, a whole download goes, a loose file by its path', pl.whole.join() === 'b' && pl.part.length === 1 && pl.part[0].files.join() === '0' && pl.loose.join() === '/loose,/g', pl);
  pl = R.removalPlan([E('a', 0, '/a0'), E('a', 1, '/a1')], T); ok('removal: nothing wanted left, the torrent goes whole', pl.whole.join() === 'a' && !pl.part.length, pl);
  const L = await load('local/lowSpace.ts'); const GB = 1024 ** 3;
  ok('low space: said when short and worth it, never for an unknown size, a week after it was put away', L.worthSaying(2 * GB, 5 * GB, GB, 0, 1e12) && !L.worthSaying(-1, 5 * GB, GB, 0, 1e12) && !L.worthSaying(20 * GB, 90 * GB, GB, 0, 1e12) && !L.worthSaying(2 * GB, 5 * GB, 0.1 * GB, 0, 1e12) && !L.worthSaying(2 * GB, 5 * GB, GB, 1e12 - 86400000, 1e12));
  /* ---- how long do you have? ---- */
  const N = await load('library/tonight.ts');
  const sh = (show, rank, at, ...m) => ({ show, title: show, kind: 'anime', at, rank, eps: m.map((x, i) => (typeof x === 'number' ? { episode: i + 1, minutes: x } : x)) });
  const pool = [sh('new', 2, 99, 24, 24), sh('next', 1, 5, 24, 24, 24, 24), sh('half', 0, 1, { episode: 5, minutes: 11, part: true }, { episode: 6, minutes: 24 }), sh('film', 2, 50, 118)];
  let p = N.tonight(pool, 30); ok('30 min: the half-watched one first, nothing over the time', p.items[0].show.show === 'half' && p.total <= 33 && p.total > 0, [p.items.map((x) => x.show.show + x.ep.episode), p.total]);
  p = N.tonight(pool, 60); ok('60 min: half watched, its next, then what is being watched', p.items.map((x) => `${x.show.show}${x.ep.episode}`).join() === 'half5,half6,next1' && p.total === 59, [p.items.map((x) => x.show.show + x.ep.episode), p.total]);
  p = N.tonight(pool, 120); ok('120 min: fuller, one show together and in order', p.total <= 132 && p.total > 100 && p.items.length <= 6 && p.items.filter((x) => x.show.show === 'next').every((x, i) => x.ep.episode === i + 1), [p.items.map((x) => x.show.show + x.ep.episode), p.total]);
  ok('another pick begins with another show, and comes round', N.tonight(pool, 60, 1).items[0].show.show === 'next' && N.tonight(pool, 60, 3).items[0].show.show === 'half', N.tonight(pool, 60, 1).items.map((x) => x.show.show));
  ok('a film for two hours, not for one', N.tonight([pool[3]], 120).items.length === 1 && !N.tonight([pool[3]], 60).items.length && N.shortest([pool[3]]) === 118);
  const mg = N.mergeShows([sh('a', 0, 3, { episode: 4, minutes: 9, part: true }), sh('a', 1, 2, { episode: 5, minutes: 24 }, { episode: 6, minutes: 24 }), sh('a', 2, 9, { episode: 2, minutes: 24, path: '/2' }, { episode: 4, minutes: 24, path: '/4' }, { episode: 5, minutes: 24, path: '/5' })]);
  ok('one show from three places: once, from the half-watched one on, the files kept', mg.length === 1 && mg[0].rank === 0 && mg[0].eps.map((e) => e.episode).join() === '4,5,6' && mg[0].eps[0].minutes === 9 && mg[0].eps[0].path === '/4' && mg[0].eps[1].path === '/5', mg[0].eps);
  ok('runtimes read', N.runtimeOf('1h 45m') === 105 && N.runtimeOf('45 min') === 45 && N.runtimeOf('2h') === 120 && N.runtimeOf('105') === 105 && N.runtimeOf(undefined) === 0, [N.runtimeOf('1h 45m'), N.runtimeOf('45 min'), N.runtimeOf('2h'), N.runtimeOf('105')]);
  /* ---- ready in my language ---- */
  const H = await load('tv/readyAlerts.ts'); const now = 1e12; const recs = [{ id: 'tt1', kind: 'tv', name: 'Made Up', ready: true }, { id: 'tt2', kind: 'tv', name: 'Other', ready: true }];
  H.hold(recs[0], [{ key: '1:4', label: 'S1E4' }, { key: '1:5', label: 'S1E5' }], now); H.hold(recs[0], [{ key: '1:5', label: 'S1E5' }], now); H.hold(recs[1], [{ key: '2:1', label: 'S2E1' }], now);
  ok('held: each episode once', H.held().length === 3, H.held());
  const told = []; const say = (a, eps) => { told.push(`${a.id}:${eps.map((e) => e.key).join('+')}`); };
  let k = await H.checkHeld(recs, async (a, x) => x.key === '1:4', say, now); ok('told only for the one with subtitles, the others wait', k === 1 && told.join() === 'tt1:1:4' && H.held().length === 2, [told, H.held()]);
  let looked = 0; await H.checkHeld(recs, async () => { looked++; return true; }, say, now + 3600e3); ok('not looked for again within three hours', looked === 0 && H.held().length === 2);
  k = await H.checkHeld([recs[0], { ...recs[1], ready: false }], async () => true, say, now + 4 * 3600e3); ok('later: told; a choice turned off holds nothing', k === 1 && told[1] === 'tt1:1:5' && H.held().length === 0, [told, H.held()]);
  H.hold(recs[0], [{ key: '3:1', label: 'S3E1' }], now); await H.checkHeld(recs, async () => null, say, now + 61 * 864e5); ok('let go after two months, never told', H.held().length === 0 && told.length === 2);
  const cand = (x) => ({ r: { title: 'Made Up 05', language: 'ar', ...x }, pack: !!x.pack, score: x.score ?? 140 }); const none = () => undefined;
  ok('ready: its own file, whole, in the language, surely its', H.readyIn([cand({ episode: 5 })], 'ar', 5, none, none) && H.readyIn([cand({ language: 'ar-SA', episode: 5 })], 'ar', 5, none, none) && !H.readyIn([cand({ episode: 5, partial: true }), cand({ episode: 5, language: 'en' }), cand({ episode: 4 }), cand({ episode: 5, pack: true }), cand({ episode: 5, score: 90 })], 'ar', 5, none, none));
  /* ---- the paste bar ---- */
  const B = await load('downloads/clipHint.ts'); const at = { leftAt: 1000, now: 60_000, lastAt: 0, onDownloads: false }; const cl = (x) => ({ text: true, at: 50_000, url: 0, other: 0, ...x });
  ok('paste: an address copied elsewhere since the app was left', B.clipOffer(cl({ url: 0.9 }), at) === 'link' && B.clipOffer(cl({ label: 'url' }), at) === 'link');
  ok('paste: what was copied in the app, seen before, old, or no text: nothing', B.clipOffer(cl({ url: 1, at: 900 }), at) === null && B.clipOffer(cl({ url: 1 }), { ...at, lastAt: 50_000 }) === null && B.clipOffer(cl({ url: 1 }), { ...at, now: 50_000 + 11 * 60_000 }) === null && B.clipOffer({ text: false, at: 50_000 }, at) === null && B.clipOffer(null, at) === null);
  ok('paste: text of no known kind only on Downloads, an email never', B.clipOffer(cl({}), at) === null && B.clipOffer(cl({ url: -1 }), { ...at, onDownloads: true }) === 'maybe' && B.clipOffer(cl({ other: 0.9 }), { ...at, onDownloads: true }) === null);
  { /* ---- after the last episode: the manga ---- */
  const G = await load('anime/mangaNext.ts'); const mg = (x) => ({ id: 9, title: 'M', relation: 'SOURCE', manga: true, format: 'MANGA', upcoming: false, url: 'u', ...x });
  const after = (o) => G.storyAfter({ ep: 12, all: 12, related: [], adaptations: [mg({})], ...o });
  ok('manga: after the last episode only', after({}).kind === 'manga' && after({}).goes === true && after({ ep: 11 }) === null && after({ all: undefined }) === null);
  ok('manga: not while a next season is out; one only announced does not hide it', after({ related: [{ relation: 'SEQUEL', upcoming: false }] }) === null && !!after({ related: [{ relation: 'SEQUEL', upcoming: true }, { relation: 'SIDE_STORY', upcoming: false }] }));
  ok('manga: a manga made from the anime is not its story going on; a novel after a manga; one finished says so', after({ adaptations: [mg({ relation: 'ADAPTATION' })] }) === null && after({ adaptations: [mg({ format: 'NOVEL' }), mg({ id: 3 })] }).id === 3 && after({ adaptations: [mg({ format: 'NOVEL' })] }).kind === 'novel' && after({ adaptations: [mg({ finished: true })] }).goes === false);
  const I = await load('anime/mangaIn.ts'); ok('manga: the page it leads to', I.mangaPath({ id: 9 }) === '/manga/work/al%3A9');
  ok('manga: from an anime\'s page a manga and a one-shot open in the app; a novel, one of unknown kind, and anybody without the section go to AniList', I.mangaHere({ id: 9, format: 'MANGA' }, true) === '/manga/work/al%3A9' && I.mangaHere({ id: 8, format: 'ONE_SHOT' }, true) === '/manga/work/al%3A8' && I.mangaHere({ id: 9, format: 'NOVEL' }, true) === null && I.mangaHere({ id: 9 }, true) === null && I.mangaHere({ id: 9, format: 'MANGA' }, false) === null && I.mangaHere({ id: 9, format: 'MANGA' }) === null);
  } { /* ---- where was I ---- */
  const W = await load('library/recap.ts'); const q = (start, text) => ({ start, end: start + 2, text });
  ok('recap: the credits are not the story', W.recapEnd(1430, 1440, 1320) === 1320 && W.recapEnd(1430, 1440) === 1440 * 0.92 && W.recapEnd(600, 1440, 1320) === 600 && W.recapEnd(1430, 1440, 80) === 1440 * 0.92);
  const L = W.lastLines([q(10, 'far away'), q(100, 'one'), q(104, '<i>two</i>'), q(108, '\u266a la la'), q(110, 'three'), q(114, 'four'), q(118, 'five'), q(300, 'later')], 120);
  ok('recap: the last four lines, no songs, nothing after', JSON.stringify(L) === '["two","three","four","five"]', JSON.stringify(L));
  ok('recap: a long silence ends them', JSON.stringify(W.lastLines([q(10, 'far away'), q(100, 'one'), q(104, 'two')], 120)) === '["one","two"]' && W.lastLines([], 50).length === 0);
  ok('recap: three pictures apart from each other, none of the credits', JSON.stringify(W.lastPics([{ url: 'a', t: 4 }, { url: 'b', t: 300 }, { url: 'c', t: 310 }, { url: 'd', t: 600 }, { url: 'e', t: 900 }, { url: 'f', t: 1400 }], 1000)) === '["c","d","e"]');
  const day = 864e5; ok('recap: two weeks since anything of it was played', W.recapDue([{ anilistId: 1, at: 0 + day }, { anilistId: 2, at: 90 * day }], 'anime:1', 100 * day) && !W.recapDue([{ anilistId: 1, at: day }, { anilistId: 1, at: 90 * day }], 'anime:1', 100 * day) && !W.recapDue([], 'anime:1', 100 * day) && W.recapDue([{ imdbId: 'tt1', anilistId: 4, at: day }], 'tv:tt1', 100 * day));
  }
  { /* ---- a quote card from the player ---- */
  const N = await load('player/quoteNow.ts'); const cs = [{ start: 10, end: 12, text: '{\\an8}<i>First</i>' }, { start: 20, end: 23, text: 'Second\\Nline' }, { start: 21, end: 24, text: 'over it' }];
  ok('quote: the line said now, the last one in a pause, none long after', N.lineAt(cs, 11) === 'First' && N.lineAt(cs, 22) === 'Second\nline\nover it' && N.lineAt(cs, 19) === 'First' && N.lineAt(cs, 60) === '', JSON.stringify(N.lineAt(cs, 22)));
  }
  { /* ---- the «Continue» tile ---- */
  const T = await load('home/tile.ts'); const it = (show, o) => ({ show, title: show, sub: '', ...o });
  const G = (u) => JSON.stringify(T.parseGo(u));
  ok('tile: a link there and back', G(T.playLink({ show: 'tv:tt0903747', season: 2, episode: 5 })) === '{"do":"play","show":"tv:tt0903747","season":2,"episode":5}' && JSON.parse(G(T.playLink({ show: 'anime:1', episode: 13 }))).episode === 13 && G(T.TODAY_LINK) === '{"do":"today"}' && G(T.DL_LINK) === '{"do":"downloads"}');
  ok('tile: another app\'s made-up link opens nothing', ['kurokawatools://go/play/x/1/2', 'kurokawatools://go/play/tv%3A..%2F..%2Fa%20b/1/1', 'kurokawatools://go/', 'kurokawatools://go/erase', 'https://e.org/go/today', 'kurokawatools://go/play/%E0%A4%A/1/1'].every((u) => T.parseGo(u) === null));
  ok('tile: the pages', T.showPath({ show: 'anime:21' }) === '/anime/21' && T.showPath({ show: 'tv:tt1', season: 3 }) === '/tv/series/tt1?s=3' && T.showPath({ show: 'film:tt9' }) === '/tv/movie/tt9');
  ok('tile: half watched first, a show once, no nameless one, six at most', JSON.stringify(T.tileItems([it('anime:1'), it('tv:tt2')], [it('anime:1'), it('anime:3'), it('anime:4', { title: '' }), it('anime:5'), it('anime:6'), it('anime:7'), it('anime:8')]).map((x) => x.show)) === '["anime:1","tv:tt2","anime:3","anime:5","anime:6","anime:7"]');
  const noon = new Date(2026, 5, 10, 12).getTime(); const h1 = 3600e3;
  ok('tile: today by the clock, in order', JSON.stringify(T.todayOnly([it('anime:1', { at: noon + 6 * h1 }), it('anime:2', { at: noon - 11 * h1 }), it('anime:3', { at: noon + 13 * h1 }), it('anime:4', { at: noon - 13 * h1 })], noon).map((x) => x.show)) === '["anime:2","anime:1"]');
  }
  { // A profile behind a PIN is not shown outside the app.
    const P = await load('home/push.ts'); const reg = (pin) => store.set('kt.profiles', JSON.stringify({ v: 1, active: 'p1', ask: true, list: [{ id: 'p1', name: 'A', color: 0, glyph: 0, created: 0, ...(pin ? { pin: { salt: 'a'.repeat(32), hash: 'b'.repeat(64), iter: 1000 } } : {}) }] }));
    reg(false); const open = P.tileOn(); reg(true); ok('tile: on, but never for a profile with a PIN', open === true && P.tileOn() === false, [open, P.tileOn()]); store.delete('kt.profiles'); }
  // (more ideas are tested below, each beside its own module)
  console.log(fails ? `${fails} FAILED` : 'all ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
