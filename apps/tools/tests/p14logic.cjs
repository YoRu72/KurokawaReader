// The title page extras in node (src/tv/extras.ts, src/tv/alerts.ts), made-up titles only: the rating value (one decimal,
// AniList's 0-100 brought to 0-10), the advisory and related titles read from a title's own data, the rating grid's data
// (columns by season, steps 0-4, none under two rated episodes), the random episode (unwatched first, all seen: any aired),
// the alert diff (first look tells nothing; later only what newly aired) and the check that raises one notice per title,
// «picked for you» ranking (hidden under three titles of history, watched or listed ones left out, best share first),
// and the stores (alerts, genres, where to watch) kept per profile or shared as designed.
// Release alerts (H11): what one tells (36 h freshness, a season's start, episodes), the unseen badge, the cap of notices,
// and Discord / Telegram: entries checked, one message a channel, a sent-state so nothing is sent twice (a stub, no site).
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 400)); if (c) passes++; else fails++; };
class Mem { constructor() { this.m = new Map(); } get length() { return this.m.size; } key(i) { return [...this.m.keys()][i] ?? null; } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } clear() { this.m.clear(); } }
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.woff2': 'empty', '.ttf': 'empty', '.otf': 'empty', '.wasm': 'empty', '.png': 'empty', '.svg': 'text' } }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
globalThis.localStorage = new Mem(); globalThis.sessionStorage = new Mem();
globalThis.window = globalThis; globalThis.document = { documentElement: { classList: { contains: () => false } }, addEventListener() {}, createElement() { return { style: {}, classList: { add() {} }, append() {}, setAttribute() {}, addEventListener() {} }; }, body: {} };
globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
globalThis.navigator = { language: 'en' };
const ep = (s, e, rating, released = '2020-01-01T00:00:00Z') => ({ id: `x:${s}:${e}`, season: s, episode: e, name: `E${e}`, released, ...(rating !== undefined ? { rating } : {}) });
(async () => {
  const X = await load('tv/extras.ts');
  // rating
  ok('rating: one decimal', X.ratingValue('7.4') === '7.4' && X.ratingValue(7) === '7.0' && X.ratingValue('8,26') === '8.3');
  ok('rating: AniList 0-100 -> 0-10', X.ratingValue(82, 100) === '8.2' && X.ratingValue(0, 100) === null);
  ok('rating: junk is none', X.ratingValue('') === null && X.ratingValue('n/a') === null && X.ratingValue(undefined) === null && X.ratingValue(11) === null);
  // advisory / similar
  ok('advisory: age rating read', X.advisoryOf({ certification: 'PG-13' }) === 'PG-13' && X.advisoryOf({ contentRating: ' TV-MA ' }) === 'TV-MA');
  ok('advisory: none, empty, markup and overlong', X.advisoryOf({}) === null && X.advisoryOf({ certification: 'Not Rated' }) === null && X.advisoryOf({ advisory: '<b>Strong language</b>' }) === 'Strong language' && X.advisoryOf({ advisory: 'x'.repeat(300) }) === null);
  const map = (x) => (x && x.id && x.name ? { id: x.id, type: 'series', name: x.name, genres: [] } : null);
  ok('similar: from the data, once each, junk skipped', X.similarOf({ similar: [{ id: 'a', name: 'A' }, { id: 'a', name: 'A' }, 5, { id: 'b', name: 'B' }] }, map).map((m) => m.id).join() === 'a,b');
  ok('similar: absent -> empty (the row stays hidden)', X.similarOf({}, map).length === 0 && X.similarOf(null, map).length === 0);
  // grid
  const vs = [ep(1, 1, '7.0'), ep(1, 2, '9.0'), ep(2, 1, '8.0'), ep(2, 3, '6.0'), ep(0, 1, '9.9'), ep(2, 2)];
  const g = X.ratingGrid(vs);
  ok('grid: columns by season, specials out, rows by episode number', g.columns.map((c) => c.season).join() === '1,2' && g.rows.join() === '1,2,3', g);
  ok('grid: min/max and steps 0..4', g.min === 6 && g.max === 9 && g.columns[1].cells.get(3).step === 0 && g.columns[0].cells.get(2).step === 4 && g.columns[0].cells.get(1).step >= 1, g.columns);
  ok('grid: a gap stays a gap', !g.columns[1].cells.has(2));
  ok('grid: under two rated episodes -> none', X.ratingGrid([ep(1, 1, '8.0'), ep(1, 2)]) === null && X.ratingGrid(undefined) === null);
  ok('grid: all equal -> the middle step', X.ratingGrid([ep(1, 1, '8.0'), ep(1, 2, '8.0')]).columns[0].cells.get(1).step === 2);
  // random
  const all = [ep(1, 1), ep(1, 2), ep(1, 3), ep(2, 1, undefined, '2999-01-01T00:00:00Z'), ep(0, 1)];
  const aired = (v) => Date.parse(v.released) <= Date.now(); const seen = new Set(['1:1', '1:2']);
  const pick = (rng) => X.randomEpisode(all, (v) => seen.has(`${v.season}:${v.episode}`), aired, rng);
  ok('random: unwatched first (only 1:3 qualifies)', [0, 0.5, 0.99].every((r) => { const v = pick(() => r); return v.season === 1 && v.episode === 3; }));
  seen.add('1:3'); const seenAll = new Set(); for (const r of [0, 0.4, 0.9]) { const v = pick(() => r); seenAll.add(`${v.season}:${v.episode}`); }
  ok('random: all seen -> any aired one; never specials or unaired', [...seenAll].every((k) => ['1:1', '1:2', '1:3'].includes(k)) && seenAll.size === 3, [...seenAll]);
  ok('random: nothing aired -> null', X.randomEpisode([ep(1, 1, undefined, '2999-01-01T00:00:00Z')], () => false, aired) === null);
  // diff
  const now = X.airedKeys([ep(1, 1), ep(1, 2), ep(1, 3), ep(2, 1, undefined, '2999-01-01T00:00:00Z'), ep(0, 1)], aired);
  ok('diff: aired keys only, specials out', now.map((x) => x.key).join() === '1:1,1:2,1:3' && now[2].label === 'S1E3');
  ok('diff: the first look tells nothing but keeps the list', X.diffEpisodes(null, now).fresh.length === 0 && X.diffEpisodes(null, now).keep.length === 3);
  const d = X.diffEpisodes(['1:1', '1:2'], now);
  ok('diff: only the newly aired', d.fresh.map((x) => x.key).join() === '1:3' && d.keep.join() === '1:1,1:2,1:3');
  ok('diff: nothing new -> nothing told', X.diffEpisodes(['1:1', '1:2', '1:3'], now).fresh.length === 0);
  ok('diff: an episode removed from the data is not told again when it returns', X.diffEpisodes(['1:1', '1:2', '1:3'], now.slice(0, 2)).keep.length === 3);
  // picked for you
  const T = (id, genres, r) => ({ id, type: 'series', name: id, genres, imdbRating: r });
  const hist = [{ genres: ['Drama', 'Crime'] }, { genres: ['Drama'] }, { genres: ['Mystery', 'Drama'] }];
  const cands = [T('a', ['Comedy'], '9'), T('b', ['Drama'], '7'), T('c', ['Drama', 'Crime'], '6'), T('d', ['Mystery'], '8'), T('e', ['Drama'], '8'), T('seen', ['Drama'], '9')];
  const r = X.pickedForYou(hist, cands, new Set(['seen']));
  ok('picked: best share first, ties by rating, none of other genres, seen left out', r.map((m) => m.id).join() === 'e,b,c,d', r.map((m) => m.id));
  ok('picked: hidden until three titles of history', X.pickedForYou(hist.slice(0, 2), cands, new Set()).length === 0 && X.pickedForYou([{ genres: [] }, ...hist.slice(0, 2)], cands, new Set()).length === 0);
  // (the genres picked at the first start, ui/onboard.ts: no history needed, they lead until history outweighs them)
  const seeded = X.pickedForYou([], cands, new Set(['seen']), 20, ['Comedy']);
  ok('picked: genres picked at the first start fill the row without any history', seeded.map((m) => m.id).join() === 'a', seeded.map((m) => m.id));
  const mixed = X.pickedForYou(hist.slice(0, 1), cands, new Set(['seen']), 20, ['Mystery']);
  ok('picked: picks and a short history together, the pick weighed as two titles', mixed[0].id === 'd' && mixed.map((m) => m.id).includes('c'), mixed.map((m) => m.id));
  ok('picked: no picks and a short history: still hidden', X.pickedForYou(hist.slice(0, 1), cands, new Set(), 20, []).length === 0);
  const TP = await load('tv/tastePicks.ts');
  TP.setTastePicks(['Drama', 'Drama', 'Comedy', 'War', 'Crime', 'Horror', 'Western']);
  ok('taste picks: kept once each, five at most', TP.tastePicks().join() === 'Drama,Comedy,War,Crime,Horror', TP.tastePicks());
  localStorage.setItem('kt.taste.genres', '{"x":1}'); ok('taste picks: junk stored → none', TP.tastePicks().length === 0);
  ok('taste picks: AniList spells «Sport» «Sports»', TP.anilistGenre('Sport') === 'Sports' && TP.anilistGenre('Drama') === 'Drama');
  const PR = await load('library/profiles.ts'); ok('taste picks are per profile', PR.PROFILE_KEYS.includes('kt.taste.genres'));
  const HL = await load('library/homeLayout.ts');
  ok('home presets: the default home is «featured»', HL.presetOf() === 'featured');
  HL.applyPreset('simple'); ok('home presets: «simple» = no hero, compact', !HL.layout().hero && HL.layout().density === 'compact' && HL.presetOf() === 'simple');
  HL.setLayout({ hero: false, density: 'comfortable' }); ok('home presets: a mix of one\'s own is neither', HL.presetOf() === null);
  HL.applyPreset('featured'); ok('home presets: «featured» = the hero with the spotlight, roomy', HL.layout().hero && HL.layout().spotlight && HL.layout().density === 'comfortable');
  ok('names: each once', X.uniqueNames([' A ', 'B', 'A', '']).join() === 'A,B');

  // an add-on's title data: rating, advisory, related titles, episode ratings read; a plain one adds none of them
  const AC = await load('tv/addonCatalog.ts');
  const rich = AC.mapMeta({ id: 'x:1', type: 'series', name: 'Lumen Street', imdbRating: 8.25, certification: 'TV-PG', similar: [{ id: 'x:2', type: 'series', name: 'Echo Valley', genres: ['Drama'] }, { nope: 1 }], videos: [{ id: 'v1', season: 1, episode: 1, title: 'One', rating: '8.0' }, { id: 'v2', season: 1, episode: 2, title: 'Two' }] }, 'addon');
  ok('add-on data: advisory, related titles and episode ratings read', rich.advisory === 'TV-PG' && rich.similar.length === 1 && rich.similar[0].id === 'x:2' && rich.videos[0].rating === '8.0' && rich.videos[1].rating === undefined, rich);
  const plain = AC.mapMeta({ id: 'x:3', type: 'series', name: 'Plain' }, 'addon'); ok('add-on data: none of them when absent', plain.advisory === undefined && plain.similar === undefined);
  // stores and the check
  const P = await load('library/profiles.ts'); P.migrate({});
  const A = await load('tv/alerts.ts');
  A.setAlert({ id: 'tt1', kind: 'tv', name: 'Glass Harbour', known: ['1:1'] }, true); A.setAlert({ id: 'tt2', kind: 'tv', name: 'Paper Comets', known: null }, true);
  ok('alerts: stored, found by id', A.alerts().length === 2 && A.alertOf('tt1').name === 'Glass Harbour');
  const told = [];
  const load2 = async (a) => (a.id === 'tt1' ? [{ key: '1:1', label: 'S1E1' }, { key: '1:2', label: 'S1E2' }] : a.id === 'tt2' ? [{ key: '1:1', label: 'S1E1' }] : null);
  let n = await A.checkAlerts(load2, (a, f) => { told.push(`${a.id}:${f.map((x) => x.label).join('+')}`); });
  ok('check: one notice for the title with a new episode, none for the first look', n === 1 && told.join() === 'tt1:S1E2', told);
  ok('check: the list kept afterwards', A.alertOf('tt1').known.join() === '1:1,1:2' && A.alertOf('tt2').known.join() === '1:1');
  n = await A.checkAlerts(load2, () => { told.push('again'); }); ok('check: the same episodes are not told twice', n === 0 && told.length === 1);
  n = await A.checkAlerts(async () => { throw new Error('offline'); }, () => { told.push('x'); }); ok('check: a failing lookup tells nothing and loses nothing', n === 0 && A.alerts().length === 2);
  A.setAlert({ id: 'tt1', kind: 'tv', name: 'Glass Harbour' }, false); ok('alert off removes it', !A.alertOf('tt1') && A.alerts().length === 1);
  // what an alert tells (H11): fresh only (36 h, after it was turned on), a season's start, the episodes, as chosen
  const H = 3600e3, T0 = Date.parse('2030-05-10T12:00:00Z'); const E = (s, e, hAgo) => ({ key: `${s}:${e}`, label: `S${s}E${e}`, ...(hAgo === undefined ? {} : { at: T0 - hAgo * H }) });
  let nt = X.alertNotice(['1:1', '1:2'], [E(1, 1, 400), E(1, 2, 200), E(1, 3, 5)], {}, T0);
  ok('notice: a new episode -> the episodes', nt.tell === 'episodes' && nt.fresh.map((x) => x.key).join() === '1:3', nt);
  nt = X.alertNotice(['1:1', '1:2'], [E(1, 1, 400), E(1, 2, 200), E(1, 3, 40)], {}, T0);
  ok('notice: aired over 36 h ago -> nothing told, but kept', nt.tell === null && nt.keep.includes('1:3'), nt);
  nt = X.alertNotice(['1:1'], [E(1, 1, 400), E(1, 2, 5)], { since: T0 - 2 * H }, T0);
  ok('notice: aired before the alert was turned on -> nothing told', nt.tell === null, nt);
  nt = X.alertNotice(['1:1', '1:2'], [E(1, 1, 400), E(1, 2, 300), E(2, 1, 3)], {}, T0);
  ok('notice: a new season above every known one -> «Season 2 has started»', nt.tell === 'season' && nt.season === 2, nt);
  nt = X.alertNotice(['1:1', '1:2'], [E(1, 1, 400), E(1, 2, 300), E(2, 1, 3)], { seasons: false }, T0);
  ok('notice: seasons off -> told as an episode', nt.tell === 'episodes', nt);
  nt = X.alertNotice(['1:1', '1:2'], [E(1, 1, 400), E(1, 2, 300), E(1, 3, 3)], { episodes: false }, T0);
  ok('notice: seasons only, a mid-season episode -> nothing', nt.tell === null, nt);
  nt = X.alertNotice(['1:1', '1:2'], [E(1, 1, 400), E(1, 2, 300), E(2, 1, 3)], { episodes: false }, T0);
  ok('notice: seasons only, a premiere -> told', nt.tell === 'season' && nt.season === 2, nt);
  ok('notice: no date -> told (nothing to judge by)', X.alertNotice(['1:1'], [E(1, 1), E(1, 2)], {}, T0).tell === 'episodes');
  ok('aired keys carry the air time', X.airedKeys([ep(1, 1, undefined, '2020-01-01T00:00:00Z')], () => true)[0].at === Date.parse('2020-01-01T00:00:00Z'));
  // kinds, unseen badge, the cap of notices
  A.setAlert({ id: 'k1', kind: 'tv', name: 'Velvet Orbit', known: ['1:1'], poster: 'https://img.invalid/p.jpg', open: '#/tv/series/k1', at: Date.now() - 5 * 3600e3 }, true);
  ok('alert: both kinds on at first, its picture and page kept', A.alertOf('k1').episodes === true && A.alertOf('k1').seasons === true && A.alertOf('k1').poster && A.alertOf('k1').open === '#/tv/series/k1');
  A.setAlertKinds('k1', { episodes: false }); A.setAlertKinds('k1', { seasons: false });
  ok('alert kinds: the last one on cannot be turned off', A.alertOf('k1').episodes === false && A.alertOf('k1').seasons === true);
  A.setAlertKinds('k1', { episodes: true });
  let pinged = 0; const unsub = A.onAlerts(() => { pinged++; });
  const told2 = []; const posted = [];
  n = await A.checkAlerts(async (a) => (a.id === 'k1' ? [E(1, 1, 300), E(2, 1, 1)].map((x) => ({ ...x, at: Date.now() - 3600e3 })) : null), (a, f, season, i) => { told2.push(`${a.id}:${season}:${i}`); }, async (notes) => { posted.push(...notes.map((x) => x.text)); });
  ok('check: a season premiere told as such, and handed on to the channels', n === 1 && told2.join() === 'k1:2:0' && posted.length === 1, { told2, posted });
  ok('unseen: the told alert is marked (the badge), listeners told', A.unseenAlerts().join() === 'k1' && pinged > 0);
  A.seenAlerts(); ok('unseen: cleared when the list is opened', A.unseenAlerts().length === 0); unsub();
  for (let i = 0; i < 13; i++) A.setAlert({ id: `c${i}`, kind: 'tv', name: `Title ${i}`, known: ['1:1'] }, true);
  const idx = []; n = await A.checkAlerts(async (a) => (a.id.startsWith('c') ? [{ key: '1:1', label: 'S1E1' }, { key: '1:2', label: 'S1E2' }] : null), (a) => { idx.push(a.id); }, null);
  ok('13 titles with news: each brought once (how many notices that makes is tests/notify.cjs\'s)', n === 13 && new Set(idx).size === 13, idx);
  const as = await A.noteOf(A.alertOf('c1'), [{ key: '2:4', label: 'S2E4' }]); ok('a series\' notice: its page, the episode, Watch and Later', as.kind === 'episodes' && as.key === 'tv:c1' && as.open === '/tv/series/c1' && as.items[0].s === 2 && as.items[0].n === 4 && as.acts.map((x) => x.id).join() === 'play,later', as);
  A.removeAlert('c0'); ok('remove: gone from the list and from the badge', !A.alertOf('c0') && !A.unseenAlerts().includes('c0'));
  for (let i = 1; i < 13; i++) A.removeAlert(`c${i}`); A.removeAlert('k1');
  // Discord / Telegram (H11-webhooks): off until set; the entries checked; one message a channel; never twice
  const W = await load('tv/webhooks.ts');
  ok('webhooks: off with nothing set', !W.webhooksOn());
  ok('webhooks: a Discord address is recognised, others not', W.DISCORD_RE.test('https://discord.com/api/webhooks/123456/abcDEF-_x') && !W.DISCORD_RE.test('https://example.invalid/api/webhooks/1/x') && !W.DISCORD_RE.test('http://discord.com/api/webhooks/1/x'));
  ok('webhooks: a Telegram token and chat id are checked', W.telegramOk({ discord: '', tgToken: '123456:ABCdefGhIJKlmnoPQRstuVWxyz', tgChat: '-100123456' }) && !W.telegramOk({ discord: '', tgToken: 'nope', tgChat: '-100123456' }) && !W.telegramOk({ discord: '', tgToken: '123456:ABCdefGhIJKlmnoPQRstuVWxyz', tgChat: '' }));
  const db = W.discordBody('Head', [{ name: 'Paper Comets', text: 'Episode S1E3 is out', poster: 'https://img.invalid/a.jpg' }, { name: 'Glass', text: 'x', poster: 'data:image/png;base64,AA' }]);
  ok('discord body: the headline, an embed a title in a cool colour, a picture only from https, no mentions', db.content === 'Head' && db.embeds.length === 2 && db.embeds[0].thumbnail.url === 'https://img.invalid/a.jpg' && !db.embeds[1].thumbnail && db.embeds[0].color === 0x2a9d8f && db.allowed_mentions.parse.length === 0, db);
  const tb = W.telegramBody('Head', Array.from({ length: 10 }, (_, i) => ({ name: `T*${i}`, text: 'new' })), '-100123456');
  ok('telegram body: plain text (no Markdown), at most eight lines and the rest counted', tb.chat_id === '-100123456' && !tb.parse_mode && tb.text.split('\n').length === 11 && tb.text.endsWith('+2') && tb.text.includes('T*0'), tb);
  const calls = []; globalThis.kurokawaTools = { http: async (o) => { calls.push(o); return { status: 204, url: o.url, headers: {}, body: '' }; } };
  W.setHookConfig({ discord: ' https://discord.com/api/webhooks/123456/abcDEF ', tgToken: '123456:ABCdefGhIJKlmnoPQRstuVWxyz', tgChat: '@my_channel' });
  ok('webhooks: on once set (trimmed), kept out of backups by its key name', W.webhooksOn() && W.hookConfig().discord.startsWith('https://') && Object.keys(localStorage.m ? Object.fromEntries(localStorage.m) : {}).some((k) => /secret/.test(k)));
  const note = (id, keys) => ({ a: { id, name: `Show ${id}`, kind: 'tv', known: [] }, fresh: keys.map((k) => ({ key: k, label: k })), text: 'Episode out' });
  let pr = await W.postNotes([note('w1', ['1:3']), note('w2', ['2:1'])]);
  ok('post: one message to each channel set, both titles in it', pr.length === 2 && pr.every((x) => x.ok && x.n === 2) && calls.length === 2 && calls[0].url.startsWith('https://discord.com/') && calls[1].url === 'https://api.telegram.org/bot123456:ABCdefGhIJKlmnoPQRstuVWxyz/sendMessage' && calls[0].method === 'POST', calls.map((c) => c.url));
  ok('post: the Telegram body names the chat', JSON.parse(calls[1].body).chat_id === '@my_channel' && JSON.parse(calls[1].body).text.includes('Show w1'));
  pr = await W.postNotes([note('w1', ['1:3']), note('w2', ['2:1'])]);
  ok('post: the same episodes are never sent twice', pr.length === 0 && calls.length === 2);
  pr = await W.postNotes([note('w1', ['1:3', '1:4'])]); ok('post: a newer episode of the same title is sent', pr.length === 2 && calls.length === 4);
  const realSet = localStorage.setItem.bind(localStorage); localStorage.setItem = (k, v) => { if (k === 'kt.webhooks.sent') throw new Error('full'); realSet(k, v); };
  pr = await W.postNotes([note('w3', ['1:1'])]); localStorage.setItem = realSet;
  ok('post: the sent-state cannot be written -> nothing sent (no repeats)', pr.length === 0 && calls.length === 4);
  // What did not arrive waits, and goes with the clock's next round; after three days it is given up.
  let up = false; const before = calls.length; globalThis.kurokawaTools.http = async (o) => { calls.push(o); return { status: up ? 204 : 503, url: o.url, headers: {}, body: '' }; };
  pr = await W.postNotes([note('w4', ['1:1'])]); ok('post: not arrived -> kept for later, and the clock is asked to come', pr.every((x) => !x.ok) && W.waiting().length === 2 && W.hooksCheck.every() > 0, W.waiting());
  let pw = await W.postWaiting(); ok('post: still away -> still kept', pw.sent === 0 && W.waiting().length === 2); up = true; pw = await W.postWaiting();
  ok('post: there again -> sent once, nothing left', pw.sent === 2 && !W.waiting().length && W.hooksCheck.every() === 0 && calls.length === before + 6, [pw, calls.length - before]);
  up = false; await W.postNotes([note('w5', ['1:1'])]); up = true; pw = await W.postWaiting(undefined, Date.now() + 4 * 86400e3); ok('post: four days late -> given up, not sent', pw.sent === 0 && !W.waiting().length);
  const many = []; globalThis.kurokawaTools.http = async (o) => { many.push(JSON.parse(o.body)); return { status: 204, url: o.url, headers: {}, body: '' }; };
  await W.postItems(Array.from({ length: 13 }, (_, i) => ({ id: `m${i}`, name: `Manga ${i}`, text: 'Chapter 2', eps: ['c2'] }))); ok('post: 13 titles -> two messages a channel, ten and three', many.filter((m) => m.embeds).map((m) => m.embeds.length).join() === '10,3', many.length);
  globalThis.kurokawaTools.http = async () => ({ status: 401, url: '', headers: {}, body: '' });
  ok('test message: a refused post is told with its status', (await W.sendTest('discord')).ok === false && (await W.sendTest('discord')).status === 401);
  W.setHookConfig({ discord: '', tgToken: '', tgChat: '' }); ok('webhooks: cleared -> off', !W.webhooksOn());
  delete globalThis.kurokawaTools;
  A.noteGenres('tt1', ['Drama', 'Crime']); ok('genres noted', A.genreLog().tt1.join() === 'Drama,Crime');
  A.recordWhere('tt1', ['My Add-on', 'My Add-on', 'Other']); ok('where to watch: names once each; cleared when none', A.whereOf('tt1').join() === 'My Add-on,Other' && (A.recordWhere('tt1', []), A.whereOf('tt1').length === 0));
  // per profile
  const keys = P.PROFILE_KEYS; ok('alerts, their badge and genres are per profile; where-to-watch is shared', keys.includes('kt.tv.alerts') && keys.includes('kt.tv.alertsUnseen') && keys.includes('kt.tv.genres') && !keys.includes('kt.tv.where'));
  console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
