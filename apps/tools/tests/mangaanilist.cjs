// AniList for manga (src/manga/alManga.ts) against a stand-in: what is asked and what comes back, the list, an entry
// written with only what changed, changes kept while AniList cannot be reached and sent later over what stands there then;
// the anime side's queue of unsent changes and its ids never see a manga. Tracking is off until he turns it on in Manga:
// signed in or not, nothing carries the account before that. No request leaves the machine.
const path = require('node:path'); const fs = require('node:fs'); const esb = require('esbuild'); const SRC = path.join(__dirname, '..', 'src', 'manga');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const same = (what, got, want) => ok(what, JSON.stringify(got) === JSON.stringify(want), { got, want });
class Mem { constructor() { this.m = new Map(); } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } key(i) { return [...this.m.keys()][i] ?? null; } get length() { return this.m.size; } }
globalThis.localStorage = new Mem(); globalThis.sessionStorage = new Mem();
const real = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'manga', 'al-manga.json'), 'utf8')); const MEDIA = new Map(Object.values(real).flatMap((x) => x.data.Page.media).map((m) => [m.id, { siteUrl: `https://anilist.co/manga/${m.id}`, ...m }]));
MEDIA.set(30013, { id: 30013, idMal: 13, title: { romaji: 'ONE PIECE', english: 'One Piece' }, format: 'MANGA', status: 'RELEASING', isAdult: false });
/* The stand-in: `list` is the user's list there, `mode` how it behaves. */
const S = { list: new Map(), mode: 'ok', asked: [], seq: 900, onAsk: null, /** An answer that is ready is held back by so many ms, a saved change is not. */ late: 0 };
const entryOut = (id) => { const e = S.list.get(id); return e ? { id: e.id, status: e.status, progress: e.progress ?? 0, progressVolumes: e.progressVolumes ?? null, score: e.score ?? 0, repeat: e.repeat ?? 0, notes: e.notes ?? null, private: e.private ?? false, startedAt: e.startedAt ?? { year: null, month: null, day: null }, completedAt: e.completedAt ?? null, updatedAt: e.updatedAt ?? 1 } : null; };
async function answer(o) {
  const { query, variables: v } = JSON.parse(o.body); S.asked.push({ query, v, auth: o.headers.Authorization }); await S.onAsk?.(query, v);
  if (S.mode === 'offline') throw new Error('Unable to resolve host'); if (S.mode === 'server') return { status: 503, body: 'busy' }; if (S.mode === 'limit') return { status: 429, headers: { 'Retry-After': '1' }, body: '{"errors":[{"message":"Too Many Requests.","status":429}]}' };
  if (S.mode === 'signedout' && o.headers.Authorization) return { status: 400, body: '{"errors":[{"message":"Invalid token","status":400}]}' };
  const data = (d) => ({ status: 200, body: JSON.stringify({ data: d }) }); const out = (m) => ({ ...m, ...(S.mode === 'dumb' ? {} : { mediaListEntry: entryOut(m.id) }) });
  if (/^\s*mutation/.test(query)) {
    if (/Delete/.test(query)) { for (const [k, e] of S.list) if (e.id === v.id) S.list.delete(k); return data({ DeleteMediaListEntry: { deleted: true } }); }
    if (S.mode === 'refuse') return { status: 400, body: '{"errors":[{"message":"validation","status":400}]}' };
    const { mediaId, ...rest } = v; if (!MEDIA.has(mediaId)) return { status: 404, body: '{"errors":[{"message":"Not Found.","status":404}]}' };
    S.list.set(mediaId, { id: ++S.seq, ...S.list.get(mediaId), ...rest, updatedAt: ++S.seq }); return data({ SaveMediaListEntry: entryOut(mediaId) });
  }
  if (S.mode === 'dumb' && /MediaListCollection/.test(query)) return data({ MediaListCollection: null });
  if (/MediaListCollection/.test(query)) { const lists = {}; for (const [id, e] of S.list) if (!v.status || v.status.includes(e.status)) (lists[e.status] ??= []).push({ ...entryOut(id), media: MEDIA.get(id) }); const l = Object.values(lists).map((entries) => ({ entries })); return data({ MediaListCollection: { lists: [...l, ...l.slice(0, 1)] } }); }
  if (/trending:/.test(query)) { const all = [...MEDIA.values()]; return data({ trending: { media: all.slice(0, 3) }, popular: { media: [null, all[4]] }, top: null, fresh: { media: [] } }); }
  let ms = [...MEDIA.values()]; if (v.id) ms = ms.filter((m) => m.id === v.id); if (v.ids) ms = ms.filter((m) => v.ids.includes(/idMal_in/.test(query) ? m.idMal : m.id)); if (v.search) ms = ms.filter((m) => JSON.stringify(m.title).toLowerCase().includes(v.search.toLowerCase())); if (v.adult === false) ms = ms.filter((m) => !m.isAdult);
  return data({ Page: { pageInfo: { hasNextPage: ms.length > 50 }, media: ms.map(out) } });
}
globalThis.window = Object.assign(new EventTarget(), { setTimeout, clearTimeout, __ktAlScale: 0.02, kurokawaTools: { http: async (o) => { const late = S.late, r = await answer(o); if (late && !/^\s*mutation/.test(JSON.parse(o.body).query)) await new Promise((q) => setTimeout(q, late)); return { url: o.url, headers: {}, ...r }; } } });
const heard = []; window.addEventListener('kt-manga-al', (e) => { if (e.detail) heard.push(e.detail); });
const until = async (f, ms = 4000) => { const t = Date.now(); while (!f() && Date.now() - t < ms) await new Promise((r) => setTimeout(r, 15)); return !!f(); };
(async () => {
  const out = await esb.build({ stdin: { contents: `export * from './alManga'; export { setAdult } from './policy'; export { mangaPrefs, setMangaPrefs } from './prefs'; export { pendingEntries, alQueue, queryCost } from '../anilist'; export * as mirror from '../anime/mirror';`, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, logLevel: 'error', loader: { '.ttf': 'empty', '.woff2': 'empty', '.css': 'empty', '.wasm': 'empty', '.svg': 'empty' } });
  const M = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
  const SBR = 31706, CSM = 105778, OP = 30013, NARUTO = 30011; const last = () => S.asked[S.asked.length - 1]; const muts = () => S.asked.filter((a) => /^\s*mutation/.test(a.query));

  /* ---- reading, signed out ---- */
  let r = await M.searchManga({ q: 'steel ball' });
  ok('search: the works as facts', r.items[0].id === SBR && r.items[0].facts.at === 'al:31706' && r.items[0].facts.authors[0] === 'Hirohiko Araki' && r.items[0].facts.ids.mal === 1706 && r.items[0].url === 'https://anilist.co/manga/31706');
  ok('… only manga is asked for, nothing for adults, no filter that is not set', /type: MANGA/.test(last().query) && last().v.adult === false && !/_in:|_greater|countryOfOrigin:|status:/.test(last().query) && !('entry' in r.items[0]) && !/mediaListEntry/.test(last().query), last());
  same('… and it is paid for as the one request it is: a fragment\'s fields are not requests', [last().query, 'query { a: Page { id } b: Page { id } ...x } fragment C on Media { id idMal title { romaji } }'].map(M.queryCost).map((n) => n < 4), [true, true]);
  await M.searchManga({ sort: 'score', origin: 'ko', adult: true, formats: ['oneshot'], notFormats: ['novel'], genres: ['Drama'], notTags: ['Long Strip'], from: 2010, to: 2012, status: 'finished', page: 3 });
  same('browsing: every filter said the way AniList takes it, nothing for adults with the switch off', last().v, { page: 3, perPage: 20, adult: false, formats: ['ONE_SHOT'], noFormats: ['NOVEL'], origin: 'KR', status: 'FINISHED', genres: ['Drama'], noTags: ['Long Strip'], from: 20099999, to: 20130000, sort: ['SCORE_DESC', 'POPULARITY_DESC'] });
  const before = S.asked.length; r = await M.searchManga({ adult: 'only', sort: 'match' }); ok('only works for adults with the switch off: nobody is asked', !r.items.length && S.asked.length === before);
  M.setAdult(true); await M.searchManga({ adult: true, formats: ['oneshot'] }); ok('with the switch on it is not told to leave them out', !('adult' in last().v), last().v);
  await M.searchManga({ adult: 'only', sort: 'match' }); M.setAdult(false); ok('only works for adults; «best match» of no words is what is trending', last().v.adult === true && last().v.sort[0] === 'TRENDING_DESC');
  ok('by MyAnimeList\'s ids too', (await M.mangaByIds([1706, 1706], undefined, 'mal')).map((x) => x.id).join() === String(SBR)); ok('details: with what it is tied to', (await M.mangaById(CSM)).facts.relations.some((x) => x.key === 'al:138829')); ok('an id that is no manga', (await M.mangaById(5)) === null);
  const rows = await M.mangaRows(); ok('the front page in one request; a row that failed is empty', rows.trending.length === 3 && rows.popular.length === 1 && rows.top.length === 0 && /isAdult: false/.test(last().query));
  ok('the list of nobody is empty, and nothing is asked', (await M.myManga()).length === 0 && !/MediaListCollection/.test(last().query));

  /* ---- signed in ---- */
  localStorage.setItem('kt.anilist.token', 'made-up'); localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 7, name: 'someone', scoreFormat: 'POINT_10' }));
  // Signed in for Anime, updated from 0.28.0 with the old switch on: Manga leaves the account alone.
  { localStorage.setItem('kt.manga.prefs', JSON.stringify({ autoProgress: true })); localStorage.setItem('kt.tmp.mangaAlWaits', JSON.stringify({ 7: { [CSM]: { change: { score: 3 }, was: {}, at: 1, tries: 0 } } })); const from = S.asked.length; same('signed in, nothing switched on: tracking is off, whatever an older version kept', [M.mangaPrefs().tracking, M.mangaPrefs().trackReading, 'autoProgress' in M.mangaPrefs(), M.trackingOn()], [false, false, false, false]);
    await M.searchManga({ q: 'steel ball' }); await M.mangaById(SBR); await M.mangaByIds([SBR, CSM]); await M.mangaRows(); const l0 = S.asked.slice(from); ok('the catalogue goes on as before, without the account: no name on any question, his entry in none of them', l0.length === 4 && l0.every((a) => !a.auth && !/mediaListEntry|MediaListCollection/.test(a.query)), l0.map((a) => [a.auth, a.query.slice(0, 60)]));
    const no = async (f) => { try { await f(); return 'done'; } catch (e) { return e.kind; } }, n0 = S.asked.length; same('nothing reads his entry or writes one: refused here, before anybody is asked, and not kept for later either', [await no(() => M.entryNow(OP)), await no(() => M.saveManga(OP, { score: 1 })), await no(() => M.removeManga(OP, 1)), await no(() => M.saveMangaOrKeep(OP, { score: 1 }, undefined)), await no(() => M.saveMangaOrKeep(OP, { score: 1 }, null)), (await M.myManga()).length, Object.keys(M.pendingManga())], ['off', 'off', 'off', 'off', 'off', 0, [String(CSM)]]);
    window.dispatchEvent(new Event('online')); window.dispatchEvent(new Event('kt-al-account')); await M.flushManga(); await new Promise((q) => setTimeout(q, 60)); same('… and what waited is not sent when the network or the sign-in comes back', [S.asked.length - n0, !!M.pendingManga()[CSM]], [0, true]); localStorage.removeItem('kt.tmp.mangaAlWaits');
    M.setMangaPrefs({ tracking: true }); ok('switched on: the old switch is gone from what is kept, the other one still off', !/autoProgress/.test(localStorage.getItem('kt.manga.prefs')) && M.trackingOn() && !M.mangaPrefs().trackReading); }
  S.list.set(OP, { id: 1, status: 'CURRENT', progress: 1000, progressVolumes: 100, score: 9, updatedAt: 50 }); S.list.set(NARUTO, { id: 2, status: 'COMPLETED', progress: 700, updatedAt: 90 });
  const l = await M.myManga(); same('his list: every work once, the latest first', l.map((x) => [x.id, x.entry.status, x.entry.progress, x.entry.volumes]), [[NARUTO, 'COMPLETED', 700, 0], [OP, 'CURRENT', 1000, 100]]);
  ok('one state of it', (await M.myManga(['COMPLETED'])).length === 1); ok('on his list, or known not to be', (await M.entryNow(OP)).progress === 1000 && (await M.entryNow(SBR)) === null); ok('… which a work\'s page does not ask, also now', !('entry' in (await M.mangaById(OP))) && !last().auth && !/mediaListEntry/.test(last().query));
  { const was = [...S.list.keys()]; for (let i = 0; i < 1440; i++) { const id = 900000 + i; MEDIA.set(id, { ...MEDIA.get(OP), id }); S.list.set(id, { id: 5000 + i, status: 'CURRENT', progress: 1, updatedAt: 10 }); }
    let turns = 0; const iv = setInterval(() => turns++, 1), n = (await M.myManga()).length; clearInterval(iv); ok('a list of 1,440 works is not read in one go: what else waits has its turn in between' /* (0 turns when it was) */, n === was.length + 1440 && turns >= 1, [n, turns]); for (const id of [...S.list.keys()]) if (!was.includes(id)) { S.list.delete(id); MEDIA.delete(id); } }
  let x = await M.saveMangaOrKeep(SBR, { progress: 12.5, volumes: 1 }, null);
  same('a new work: put under «reading», whole chapters only', [x.sent, last().v, x.entry.progress], [true, { mediaId: SBR, status: 'CURRENT', progress: 12, progressVolumes: 1 }, 12]);
  x = await M.saveMangaOrKeep(OP, { progress: 1001 }, l[1].entry); same('only what changed is written: score, notes and volumes are left alone', [last().v, S.list.get(OP).score, S.list.get(OP).progressVolumes], [{ mediaId: OP, progress: 1001 }, 9, 100]);
  await M.saveManga(OP, { startedAt: { year: 2020, month: 1 }, completedAt: {}, score: 7.5 }); same('dates and a score', last().v, { mediaId: OP, score: 7.5, startedAt: { year: 2020, month: 1, day: null }, completedAt: null });

  /* ---- not reachable ---- */
  S.mode = 'offline'; const was = await (async () => { S.mode = 'ok'; const e = await M.entryNow(OP); S.mode = 'offline'; return e; })();
  x = await M.saveMangaOrKeep(OP, { progress: 1003 }, was); ok('kept, and said to be not sent yet', !x.sent && x.entry.progress === 1003 && M.pendingManga()[OP].change.progress === 1003 && M.pendingManga()[OP].was.progress === 1001, M.pendingManga());
  x = await M.saveMangaOrKeep(OP, { progress: 1005, score: 10 }, x.entry); same('changed again before it went: the last word, over what stood before the first', [M.pendingManga()[OP].change, M.pendingManga()[OP].was.progress], [{ progress: 1005, score: 10 }, 1001]);
  ok('the anime side\'s queue never sees it, nor do its settings', Object.keys(M.pendingEntries()).length === 0 && ![...localStorage.m.entries()].some(([k, v]) => k !== 'kt.tmp.mangaAlWaits' && v.includes('1005')));
  S.list.get(OP).progress = 1010; S.list.get(OP).status = 'PAUSED'; let n = muts().length; S.mode = 'ok'; window.dispatchEvent(new Event('online'));
  ok('back online it goes by itself', await until(() => !Object.keys(M.pendingManga()).length)); same('… what was read elsewhere since is never undone', [S.list.get(OP).progress, S.list.get(OP).status, S.list.get(OP).score, muts().length - n], [1010, 'PAUSED', 10, 1]);
  ok('… and it is told', heard.some((h) => h.sent === OP));
  S.mode = 'server'; await M.saveMangaOrKeep(CSM, { progress: 5, status: 'CURRENT' }, null); S.list.set(CSM, { id: 5, status: 'COMPLETED', progress: 97 }); n = muts().length; S.mode = 'ok'; await M.flushManga();
  ok('a new entry he meanwhile finished on another device is left as it is', S.list.get(CSM).status === 'COMPLETED' && S.list.get(CSM).progress === 97 && muts().length === n && !Object.keys(M.pendingManga()).length);

  /* ---- what is left of a kept change ---- */
  const E = (o) => ({ status: 'CURRENT', progress: 10, volumes: 1, score: 0, repeat: 0, ...o });
  same('lowered by himself: only if nobody changed it since', [M.mergeChange(E(), { change: { progress: 4 }, was: { progress: 10 } }), M.mergeChange(E({ progress: 12 }), { change: { progress: 4 }, was: { progress: 10 } })], [{ progress: 4 }, null]);
  same('a state changed there since stays', [M.mergeChange(E({ status: 'DROPPED' }), { change: { status: 'COMPLETED', progress: 20 }, was: { status: 'CURRENT', progress: 10 } }), M.mergeChange(E(), { change: { status: 'COMPLETED', progress: 20 }, was: { status: 'CURRENT', progress: 10 } })], [{ progress: 20 }, { progress: 20, status: 'COMPLETED' }]);
  same('gone from the list there: put back whole', M.mergeChange(null, { change: { progress: 11 }, was: { progress: 10 } }), { status: 'CURRENT', progress: 11 });
  same('dates and scores: only over what he saw', [M.mergeChange(E({ score: 8 }), { change: { score: 5 }, was: { score: 6 } }), M.mergeChange(E({ score: 6 }), { change: { score: 5, completedAt: { year: 2026, month: 1, day: 1 } }, was: { score: 6 } })], [null, { score: 5, completedAt: { year: 2026, month: 1, day: 1 } }]);

  /* ---- while it is being sent; refused; signed out; another account ---- */
  S.mode = 'server'; await M.saveMangaOrKeep(SBR, { progress: 20 }, await (async () => E({ progress: 12 }))()); S.mode = 'ok'; let once = true;
  S.onAsk = async (q) => { if (once && /^\s*mutation/.test(q)) { once = false; S.mode = 'server'; const p = JSON.parse(localStorage.getItem('kt.tmp.mangaAlWaits')); p[7][SBR] = { change: { progress: 25 }, was: { progress: 12 }, at: Date.now() + 5, tries: 0 }; localStorage.setItem('kt.tmp.mangaAlWaits', JSON.stringify(p)); S.mode = 'ok'; } };
  await M.flushManga(); ok('changed while the older change was on its way: the newer one is not lost', M.pendingManga()[SBR]?.change.progress === 25, M.pendingManga()); S.onAsk = null; await M.flushManga(); ok('… and goes next', S.list.get(SBR).progress === 25 && !Object.keys(M.pendingManga()).length);
  S.mode = 'refuse'; let threw = false; await M.saveMangaOrKeep(SBR, { progress: 26 }, null).catch(() => { threw = true; }); ok('a refusal for good is told at once, not kept', threw && !Object.keys(M.pendingManga()).length);
  S.mode = 'server'; await M.saveMangaOrKeep(SBR, { progress: 30 }, E({ progress: 25 })); await M.saveMangaOrKeep(999999, { progress: 1 }, null); S.mode = 'ok'; await M.flushManga(); ok('a work that is gone there is let go and said; the others still go', !Object.keys(M.pendingManga()).length && S.list.get(SBR).progress === 30 && heard.some((h) => h.refused === 999999), M.pendingManga());
  S.mode = 'server'; await M.saveMangaOrKeep(SBR, { progress: 31 }, E({ progress: 30 })); S.mode = 'signedout'; await M.flushManga(); S.mode = 'ok';
  ok('the sign-in ended: kept for that account, out of sight of the next one', localStorage.getItem('kt.anilist.token') === null && JSON.parse(localStorage.getItem('kt.tmp.mangaAlWaits'))[7][SBR].change.progress === 31 && !Object.keys(M.pendingManga()).length);
  localStorage.setItem('kt.anilist.token', 'x'); localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 8, name: 'other', scoreFormat: 'POINT_10' })); n = muts().length; window.dispatchEvent(new Event('kt-al-account')); await new Promise((q) => setTimeout(q, 60)); ok('another account is sent nothing of it', muts().length === n);
  localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 7, name: 'someone', scoreFormat: 'POINT_10' })); window.dispatchEvent(new Event('kt-al-account')); ok('signed in again: sent', await until(() => S.list.get(SBR).progress === 31 && localStorage.getItem('kt.tmp.mangaAlWaits') === null));
  S.mode = 'server'; const cs = M.pendingManga(); await M.saveMangaOrKeep(SBR, { progress: 32 }, E({ progress: 31 })); S.mode = 'ok'; await M.removeManga(SBR, S.list.get(SBR).id); ok('taken off the list: what waited for it goes too', !S.list.has(SBR) && !Object.keys(M.pendingManga()).length, cs);
  localStorage.setItem('kt.tmp.mangaAlWaits', '[broken'); ok('an unreadable store is an empty one', Object.keys(M.pendingManga()).length === 0);

  /* ---- an entry nobody has read is not «no entry» ---- */
  localStorage.removeItem('kt.tmp.mangaAlWaits'); const FULL = { id: 77, status: 'COMPLETED', progress: 100, progressVolumes: 10, score: 8, repeat: 2, private: true, notes: 'mine', startedAt: { year: 2020, month: 1, day: 2 }, completedAt: { year: 2021, month: 3, day: 4 }, updatedAt: 5 }; const put = (id, o = {}) => S.list.set(id, { ...FULL, ...o }), stands = (id) => { const { updatedAt, id: _id, ...e } = S.list.get(id); return e; }; put(CSM); const all = stands(CSM);
  n = S.asked.length; x = await M.saveMangaOrKeep(CSM, { score: 9 }, undefined); same('not known: it is asked for first, and only what he changed is sent', [S.asked.length - n, last().v, x.sent, x.entry.status, x.entry.private], [2, { mediaId: CSM, score: 9 }, true, 'COMPLETED', true]); same('… his state, chapters, dates, notes and «Private» stay', stands(CSM), { ...all, score: 9 });
  S.list.delete(OP); x = await M.saveMangaOrKeep(OP, { score: 7 }, undefined); same('… and he has none: put under «reading»', last().v, { mediaId: OP, status: 'CURRENT', score: 7 });
  put(CSM); S.mode = 'server'; x = await M.saveMangaOrKeep(CSM, { score: 5, private: false }, undefined); ok('nobody answers: kept, and no entry is made up', !x.sent && !('entry' in x) && !M.pendingManga()[CSM].change.status, [x, M.pendingManga()]);
  x = await M.saveMangaOrKeep(CSM, { score: 4 }, undefined); S.mode = 'ok'; n = muts().length; await M.flushManga(); same('… sent later: his last word, and that alone', [last().v, muts().length - n, stands(CSM)], [{ mediaId: CSM, score: 4, private: false }, 1, { ...all, score: 4, private: false }]);
  put(CSM); S.mode = 'server'; await M.saveMangaOrKeep(CSM, { completedAt: { year: 2022, month: 5, day: 6 } }, undefined); S.mode = 'ok'; x = await M.saveMangaOrKeep(CSM, { score: 6 }, undefined); same('changed again when it answers: both go, over what stands there', [x.sent, x.entry.status, stands(CSM)], [true, 'COMPLETED', { ...all, score: 6, completedAt: { year: 2022, month: 5, day: 6 } }]);
  M.keepManga(CSM, { progress: 120, status: 'CURRENT', startedAt: { year: 2026, month: 1, day: 1 }, score: 1 }); put(CSM, { status: 'REPEATING', progress: 3 }); n = muts().length; await M.flushManga(); ok('read on without knowing that he reads it again there: that reading stays as it is', stands(CSM).progress === 3 && stands(CSM).status === 'REPEATING' && stands(CSM).score === 8 && muts().length === n, stands(CSM));
  // «He has none», read a while ago: he may have put it on his list elsewhere since.
  S.list.delete(CSM); ok('known to have none', (await M.entryNow(CSM)) === null && M.entrySeen(CSM) === null); put(CSM); const clock = Date.now; Date.now = () => clock() + 5 * 60e3; x = await M.saveMangaOrKeep(CSM, { score: 3 }, null); Date.now = clock; same('«none», read minutes ago: looked at again before anything is written', [last().v, stands(CSM).status], [{ mediaId: CSM, score: 3 }, 'COMPLETED']);
  // What cannot be read is not «none» either.
  put(CSM, { status: 'SOMETHING_NEW' }); threw = false; await M.entryNow(CSM).catch(() => { threw = true; }); ok('a state this app does not know: not «none»', threw && !('entry' in (await M.mangaById(CSM))) ); n = muts().length; await M.saveMangaOrKeep(CSM, { score: 2 }, undefined).catch(() => undefined); ok('… nothing is written over it', muts().length === n && S.list.get(CSM).status === 'SOMETHING_NEW');
  put(CSM); S.mode = 'dumb'; threw = false; await M.entryNow(CSM).catch(() => { threw = true; }); ok('an answer that does not say: not «none»', threw); x = await M.saveMangaOrKeep(CSM, { score: 2 }, undefined); ok('… kept for later', !x.sent && !x.entry && M.pendingManga()[CSM].change.score === 2); let none = false; await M.myManga().catch(() => { none = true; }); ok('an answer without a list is not an empty list', none); S.mode = 'ok'; await M.flushManga();
  // The sign-in ends while it is sent: the change waits for him, not for nobody.
  put(CSM); S.mode = 'signedout'; x = await M.saveMangaOrKeep(CSM, { score: 10 }, undefined); S.mode = 'ok'; ok('the sign-in ended: kept under his own name', !x.sent && JSON.parse(localStorage.getItem('kt.tmp.mangaAlWaits'))[7][CSM].change.score === 10 && localStorage.getItem('kt.anilist.token') === null, localStorage.getItem('kt.tmp.mangaAlWaits'));
  threw = false; await M.entryNow(CSM).catch(() => { threw = true; }); ok('signed out: his entry is not known, rather than none', threw && M.entrySeen(CSM) === undefined && !('entry' in (await M.mangaById(CSM)))); localStorage.setItem('kt.anilist.token', 'x'); localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 7, name: 'someone', scoreFormat: 'POINT_10' })); await M.flushManga(); same('… and sent once he is back', stands(CSM), { ...all, score: 10 });

  /* ---- an answer that comes after a change was saved is the older word ---- */
  { localStorage.removeItem('kt.tmp.mangaAlWaits'); S.list.delete(CSM); const behind = async (ask, change) => { S.late = 200; const p = ask(); await new Promise((q) => setTimeout(q, 40)); S.late = 0; await change(); return p; };
    let e = await behind(() => M.entryNow(CSM), () => M.saveMangaOrKeep(CSM, { status: 'COMPLETED' }, null)); same('«Completed» chosen while the entry was still asked for: it stays', [e?.status, M.entrySeen(CSM)?.status], ['COMPLETED', 'COMPLETED']);
    await M.saveMangaOrKeep(CSM, { score: 9 }, e); same('… and a score after it does not make it «reading» again', [last().v, S.list.get(CSM).status], [{ mediaId: CSM, score: 9 }, 'COMPLETED']);
    e = await behind(() => M.myManga(), () => M.saveManga(CSM, { score: 5 })); same('… and for the whole list', [e.find((y) => y.id === CSM).entry.score, M.entrySeen(CSM).score], [5, 5]);
    e = await behind(() => M.myManga(), () => M.removeManga(CSM, S.list.get(CSM).id)); same('taken off the list while it was on its way: it does not come back', [e.some((y) => y.id === CSM), M.entrySeen(CSM)], [false, null]);
    put(CSM); S.late = 200; const old = M.myManga(); await new Promise((q) => setTimeout(q, 40)); S.late = 0; S.list.get(CSM).score = 3; await M.entryNow(CSM); await old; same('two questions, answered the other way round: the later one counts', M.entrySeen(CSM).score, 3); }

  /* ---- read to its end while nobody knew what stands there ---- */
  { const D = { year: 2026, month: 5, day: 6 }, at = new Date(2026, 4, 6).getTime(), end = { change: { progress: 20, status: 'COMPLETED' }, was: {}, at }, older = { ...end, change: { ...end.change, startedAt: D, completedAt: D } };
    for (const [name, p] of [['', end], [' (as an older version kept it)', older]]) same(`no day is made up${name}: the end only with the state, none where one stands or where it was finished before, both on a new entry`, [M.mergeChange(E(), p), M.mergeChange(E({ completedAt: { year: 2020, month: 1, day: 1 } }), p), M.mergeChange(E({ status: 'COMPLETED', progress: 20 }), p), ['startedAt', 'completedAt'].map((k) => M.mergeChange(null, p)[k])], [{ progress: 20, status: 'COMPLETED', completedAt: D }, { progress: 20, status: 'COMPLETED' }, null, [D, D]]);
    same('… a day he set himself is written', M.mergeChange(E(), { change: { status: 'COMPLETED', completedAt: D }, was: {}, own: ['status', 'completedAt'], at: at + 9e8 }), { status: 'COMPLETED', completedAt: D }); }

  /* ---- a change that waits is not lost without a word ---- */
  { put(CSM); S.mode = 'server'; await M.saveMangaOrKeep(CSM, { score: 6 }, E({ score: 8 })); const old = (n) => { const p = JSON.parse(localStorage.getItem('kt.tmp.mangaAlWaits')); p[7][CSM].tries = n; localStorage.setItem('kt.tmp.mangaAlWaits', JSON.stringify(p)); }; old(39); await M.flushManga(); await M.flushManga(); same('AniList away once more after 39 times: the change still waits', M.pendingManga()[CSM]?.change, { score: 6 });
    S.mode = 'dumb'; heard.length = 0; await M.flushManga(); same('an answer of no use, for the 40th time: let go, and said', [M.pendingManga()[CSM], heard], [undefined, [{ refused: CSM }]]);
    S.mode = 'server'; await M.saveMangaOrKeep(CSM, { score: 6 }, E({ score: 8 })); S.mode = 'signedout'; const x2 = await M.saveMangaOrKeep(CSM, { score: 7 }, E({ score: 6 })); S.mode = 'ok'; same('the sign-in ends with an older change: not said to be sent', [x2.sent, JSON.parse(localStorage.getItem('kt.tmp.mangaAlWaits'))[7][CSM].change.score], [false, 7]);
    localStorage.setItem('kt.anilist.token', 'x'); localStorage.setItem('kt.anilist.user', JSON.stringify({ id: 7, name: 'someone', scoreFormat: 'POINT_10' })); await M.flushManga(); same('… and sent when he is back', stands(CSM).score, 7); }

  /* ---- not tracked any more ---- */
  { put(CSM); S.mode = 'server'; await M.saveMangaOrKeep(CSM, { score: 2 }, E({ score: 8 })); const back = M.letGo(CSM); S.mode = 'ok'; const n1 = S.asked.length; await M.flushManga(); same('what waited for an entry he stops tracking is not sent', [Object.keys(M.pendingManga()), S.asked.length - n1], [[], 0]); back(); await M.flushManga(); same('… and undone, it goes', S.list.get(CSM).score, 2); }
  ok('all through: whatever carries the account is about his own list, and nothing else carries it', S.asked.every((a) => !!a.auth === /mediaListEntry|MediaListCollection|^\s*mutation/.test(a.query)), S.asked.filter((a) => !!a.auth !== /mediaListEntry|MediaListCollection|^\s*mutation/.test(a.query)).map((a) => a.query.slice(0, 80)).slice(0, 3));

  /* ---- the anime side ---- */
  ok('nothing here asked for a show, and no manga id was learnt as one', S.asked.every((a) => !/type: ANIME/.test(a.query)) && ![...localStorage.m.values()].some((v) => /31706|105778/.test(v)) && typeof M.mirror.alIdOf === 'function' && !M.mirror.alIdOf(1706));

  console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
