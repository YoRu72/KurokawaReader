// node tests/mangabell.cjs : what is told of a work by his choice for it (src/manga/bell.ts), worked out by the check for
// new chapters (updates.ts `learn`): every language at once, only the one it is read in, only official releases, nothing.
// And that nothing of it changes what is listed under Updates or downloaded. In node, no engine, nothing is asked.
const F = require('./helpers/mangaShelfFake.cjs'); const { ok, T0 } = F; const DAY = 864e5;
const same = (n, a, b) => ok(n, JSON.stringify(a) === JSON.stringify(b), a);
(async () => {
  const M = await F.load(['updates', 'bell', 'known', 'watch']); const { updates: U, bell: B, known: K, watch: W } = M;
  const ref = (sourceId) => ({ sourceId, url: `/m/${sourceId}`, edition: 'main', linkedBy: 'id' });
  const work = { key: 'al:30013', ids: { al: 30013 }, titles: [{ text: 'One Piece', kind: 'main', from: 'al', lang: 'en' }], authors: [], format: 'manga', origin: 'ja', status: 'ongoing', genres: [], synopses: [], adult: false, editions: [{ id: 'main' }], sourceRefs: [ref('ar'), ref('en'), ref('pub')] };
  const entry = { workKey: work.key, work, category: [], preferredGroups: [], readKeys: [], addedAt: 0, lang: 'ar' };
  const ch = (id, n, o = {}) => ({ url: `/${id}/${n}`, name: `Chapter ${n}`, number: n, at: T0 - DAY, ...o });
  const known = (n, l, o = {}) => ({ k: `n:${n}`, n, l, at: T0 - 3 * DAY, f: T0 - 3 * DAY, ...o });
  const from = Object.fromEntries(['ar', 'en', 'pub'].map((id) => [id, { n: 5, at: T0 - DAY }]));
  const look = (info, lists, old, o = {}) => U.learn({ key: work.key, work, entry: { ...entry, readKeys: o.read ?? [] }, info: { total: 1, checkedAt: T0 - DAY, from, ...info }, wishes: o.wishes ?? [] }, { lists: lists.map(([sourceId, chapters, marks]) => ({ sourceId, lang: sourceId === 'pub' ? 'en' : sourceId, chapters, ...(marks ? { marks } : {}) })), asked: [], failed: [], all: true }, old, ['ar', 'en'], T0, o.said);
  const nums = (l) => l.map((r) => r.n).sort((a, b) => a - b), of = (r) => ({ tell: nums(B.toTell(r.due)), get: nums(B.toGet(r.due)), listed: nums(r.rows) });
  const ar = (...n) => ['ar', n.map((x) => ch('ar', x))], en = (...n) => ['en', n.map((x) => ch('en', x))], pub = (...n) => ['pub', n.map((x) => ch('pub', x, { name: `#${x}` })), ['publisher']];

  same('never chosen: the language it is read in', B.bellOf({}), 'lang'); same('something else kept there counts as never chosen', B.bellOf({ bell: 'loud' }), 'lang');
  const old = [known(1100, ['ar', 'en']), known(1101, ['ar', 'en'])];
  same('his language: its new chapter is told and downloaded', of(look({}, [ar(1100, 1101, 1102), en(1100, 1101, 1102)], old)), { tell: [1102], get: [1102], listed: [1102] });
  same('… another language of his that is ahead says nothing', of(look({}, [ar(1100, 1101), en(1100, 1101, 1102)], old)), { tell: [], get: [], listed: [] });
  const ahead = look({ bell: 'all' }, [ar(1100, 1101), en(1100, 1101, 1102)], old);
  same('all: told at once in the other language, and not downloaded in it', of(ahead), { tell: [1102], get: [], listed: [1102] });
  same('… there in his own later: not told twice, downloaded then', (() => { const r = look({ bell: 'all' }, [ar(1100, 1101, 1102), en(1100, 1101, 1102)], ahead.known, { said: ahead.said }); return { ...of(r), row: r.now.map((x) => x.l) }; })(), { tell: [], get: [1102], listed: [], row: ['ar'] });
  same('none: listed and downloaded, not told', of(look({ bell: 'none' }, [ar(1100, 1101, 1102)], old)), { tell: [], get: [1102], listed: [1102] });
  same('… except what he asked for by name', of(look({ bell: 'none' }, [ar(1100, 1101, 1102, 1103)], old, { wishes: [{ from: 1103, at: T0 - DAY }] })).tell, [1103]);

  const first = look({ bell: 'official' }, [ar(1100, 1101), pub(1100)], old);
  same('official: what was there when he chose is only learned', { ...of(first), top: first.info.offTop }, { tell: [], get: [], listed: [], top: 1100 });
  const fans = look({ bell: 'official', offTop: 1100 }, [ar(1100, 1101, 1102), pub(1100)], old);
  same('… a fan release: listed and downloaded, not told', { ...of(fans), top: fans.info.offTop }, { tell: [], get: [1102], listed: [1102], top: 1100 });
  const came = look({ bell: 'official', offTop: 1100 }, [ar(1100, 1101, 1102), pub(1100, 1101)], [...old, known(1102, ['ar'])]);
  same('… its official release of a chapter fans had: told, not downloaded again', { ...of(came), top: came.info.offTop, at: came.due.map((r) => r.s) }, { tell: [1101], get: [], listed: [], top: 1101, at: ['pub'] });
  same('… told once', of(look({ bell: 'official', offTop: 1101 }, [ar(1100, 1101), pub(1100, 1101)], old)), { tell: [], get: [], listed: [] });
  same('… read already: not told', of(look({ bell: 'official', offTop: 1100 }, [pub(1100, 1101)], old, { read: ['n:1101'] })).tell, []);
  same('… official and new: the notice leads to the official one', look({ bell: 'official', offTop: 1100 }, [ar(1101, 1102), pub(1101, 1102)], old).due.filter((r) => !r.q && r.n === 1102).map((r) => r.s), ['pub']);
  same('… a site that marks its uploads as official counts too', of(look({ bell: 'official', offTop: 1100 }, [['en', [ch('en', 1102, { scanlator: 'Official' })]]], old)).tell, [1102]);
  same('… nobody official asked this time: what is known stays', look({ bell: 'official', offTop: 1100 }, [ar(1101)], old).info.offTop, 1100);
  same('… a publisher found late brings many: only the last days', of(look({ bell: 'official', offTop: 1000 }, [['pub', Array.from({ length: 40 }, (_, i) => ch('pub', 1062 + i, { at: i > 38 ? T0 - DAY : T0 - 90 * DAY })), ['publisher']]], Array.from({ length: 41 }, (_, i) => known(1061 + i, ['ar'])))).tell, [1101]);
  same('back to his language: nothing of it stays', look({ offTop: 1100 }, [ar(1100, 1101), pub(1100)], old).info.offTop, undefined);
  same('the site a publisher runs is remembered as such', [came.info.from.pub.p, came.info.from.ar.p], [1, undefined]);

  const j = (a, b) => B.joinDue(a, b).map((r) => [r.n, r.q ?? 0, r.late ?? 0]); const row = (n, o = {}) => ({ w: 'x', k: `n:${n}`, n, l: 'ar', s: 'ar', u: '', f: T0, ...o });
  same('found twice before it is told: both reasons hold', j([row(1, { late: 1 }), row(2, { q: 1 })], [row(1, { q: 1 }), row(3)]), [[2, 1, 0], [1, 0, 0], [3, 0, 0]]);
  const S = new Map([['ar', { id: 'ar', name: 'Any', pkg: 'x.ar.any', lang: 'ar', supported: true }], ['pub', { id: 'pub', name: 'MANGA Plus', pkg: 'x.all.mangaplus', lang: 'en', supported: true }]]);
  const pick = (bell) => W.placesOf({ work, entry, info: { from: { ar: { n: 9, top: 1102, at: 1 }, pub: { n: 9, top: 1100, at: 1 } }, ...(bell ? { bell } : {}) } }, ['ar', 'en'], { sources: S, now: T0 })[0].ref.sourceId;
  same('the publisher\'s own site watches for who waits for official ones, else the one that is ahead', [pick('official'), pick()], ['pub', 'ar']);
  { await K.editInfo(work.key, { offTop: 4, own: 7 }); await B.setBell(work.key, 'none'); const a = await K.infoOf(work.key); await B.setBell(work.key, 'lang'); const b = await K.infoOf(work.key); same('kept with the work, beside his other choices; the usual one takes no room', [a, b], [{ own: 7, bell: 'none' }, { own: 7 }]); }
  F.done();
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
