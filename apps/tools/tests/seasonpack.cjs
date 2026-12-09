// Season download for a show with no batch (src/anime/seasonPack.ts), node only, on real Nyaa feeds saved in
// tests/data/seasonpack/ (December 2026, trimmed: title, date, seeders, info hash, size). The Apothecary Diaries
// season 3 (airing, 10 out; SubsPlease and ASW number it from the first season, 49–58; season 2's episodes and batch
// in the same results) and The Classroom of a Black Cat and a Witch (24, done; batches out; a dual-audio re-run of
// 1–4 in November). Checked: the feed read; the groups found from the names (VARYG's at the end of the name) with
// coverage, resolutions, codecs, sources, sizes, seeders, newest date; the smart pick one line for the whole season;
// a group asked by any spelling; HEVC asked, with its fallback flagged; a hole filled from another group and
// flagged; v2 and REPACK over v1; a batch never an episode, offered instead; an episode set by hand; another season
// never mixed in; missing episodes; the search through the user's sources (two, one failing; counts, joined copies, the cap), the preferred groups; the hand-off to the download entry. Nothing
// leaves this machine: no feed, tracker or peer is contacted.
const path = require('node:path'); const fs = require('node:fs'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src'); const FX = path.join(__dirname, 'data', 'seasonpack');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const STUBS = {
  http: `export const request = () => { throw new Error('no network in this test'); };`,
  'anime/providers': `export const buildQuery = () => { throw new Error('no sources in this test'); };`,
  'streams/gather': `export const sourcesFor = () => { throw new Error('no sources in this test'); }; export const SOURCE_TIMEOUT = 1;`,
  'anime/auto': `export const addFor = (...a) => globalThis.__add(...a);`,
  'anime/epState': `export const haveEpisodes = async () => globalThis.__have ?? new Set(); export const showRefOf = (a, t) => ({ titles: [a.title, ...t], season: 3, offset: 48 });`,
  anilist: `export const titlesOf = (a) => a.synonyms ?? [];`,
};
const stubPlugin = { name: 'stubs', setup(b) {
  b.onResolve({ filter: /^\.\.?\// }, (a) => { const rel = path.relative(SRC, path.resolve(a.resolveDir, a.path)).replace(/\\/g, '/').replace(/\.ts$/, ''); return STUBS[rel] !== undefined ? { path: rel, namespace: 'stub' } : undefined; });
  b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'js' }));
} };

const APO = { titles: ['Kusuriya no Hitorigoto', 'The Apothecary Diaries', 'Kusuriya no Hitorigoto 3rd Season'], season: 3, offset: 48, episodes: 24, aired: 10 };
const KUR = { titles: ['Kuroneko to Majo no Kyoushitsu', 'The Classroom of a Black Cat and a Witch'], season: 1, episodes: 24 };
const xml = { apo: fs.readFileSync(path.join(FX, 'apothecary.xml'), 'utf8'), kur: fs.readFileSync(path.join(FX, 'kuroneko.xml'), 'utf8') };

(async () => {
  const out = await esb.build({ stdin: { contents: `export * from './anime/seasonPack';`, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, plugins: [stubPlugin], logLevel: 'error' });
  const { rss } = require('./seasonpackfeed.cjs');
  const P = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
  const apo = rss(xml.apo); const kur = rss(xml.kur);
  const all = (plan) => plan.entries.map((e) => e.release);

  // ---------- the feed ----------
  ok('feed: every item read', apo.length === (xml.apo.match(/<item>/g) || []).length && kur.length > 200, [apo.length, kur.length]);
  const sp58 = apo.find((r) => r.title.startsWith('[SubsPlease] Kusuriya no Hitorigoto - 58 (1080p)'));
  ok('feed: hash, magnet, size in GiB/MiB, seeders, date', sp58 && /^[a-f0-9]{40}$/.test(sp58.hash) && sp58.link.startsWith(`magnet:?xt=urn:btih:${sp58.hash}`) && Math.abs(sp58.size - 904.4 * 2 ** 20) < 2 ** 20 && sp58.seeders > 0 && sp58.date instanceof Date && sp58.date.getUTCFullYear() === 2026, sp58);
  ok('groups: by name, the scene-style end too', P.groupOf('Show S01E02 1080p CR WEB-DL AAC2.0 H.264-VARYG (Alt (2024) 2nd Season, Multi-Subs)') === 'VARYG' && P.groupOf('[Erai-raws] Show - 01 [1080p]') === 'Erai-raws' && P.groupOf('Show - 01 [1080p]') === undefined && P.groupOf('Show S01E01 1080p WEB-DL') === undefined);
  ok('groups: spelling variants joined', P.groupKeyOf('Erai-raws') === 'ERAIRAWS' && P.groupKeyOf('erai') === 'ERAIRAWS' && P.groupKeyOf('[ToonsHub]'.slice(1, -1)) === 'TOONSHUB');
  ok('audio: MULTi is audio, Multi-Subs is not', P.audioOf('X 1080p CR WEB-DL MULTi AAC2.0 H.264-VARYG (Y, Multi-Audio, Multi-Subs)') === 'multi' && P.audioOf('X 1080p CR WEB-DL AAC2.0 H.264-VARYG (Y, Multi-Subs)') === 'sub' && P.audioOf('X DUAL AAC2.0') === 'dual' && P.audioOf('[Yameii] X [English Dub]') === 'dub');

  // ---------- group discovery ----------
  const an = P.analyze(APO, apo); const g = (k) => an.groups.find((x) => x.key === k);
  for (const k of ['SUBSPLEASE', 'ERAIRAWS', 'VARYG', 'TOONSHUB', 'JUDAS', 'ASW']) ok(`discovery: ${k} found covering 1–10`, g(k) && g(k).covered.length === 10 && !g(k).missing.length, g(k) && g(k).covered);
  ok('discovery: Erai-raws in two codecs and two resolutions, CR web, multi-subs', eqSet(g('ERAIRAWS').codecs, ['avc', 'hevc']) && eqSet(g('ERAIRAWS').resolutions, [1080, 720]) && g('ERAIRAWS').sources.includes('CR WEB-DL') && g('ERAIRAWS').multiSubs, g('ERAIRAWS'));
  ok('discovery: VARYG from CR and NF, H.264', g('VARYG').sources.includes('CR WEB-DL') && g('VARYG').sources.includes('NF WEB-DL') && eqSet(g('VARYG').codecs, ['avc']), g('VARYG'));
  ok('discovery: sizes, seeders, newest date', g('JUDAS').typicalSize < 400 * 2 ** 20 && g('SUBSPLEASE').typicalSize > g('JUDAS').typicalSize && g('SUBSPLEASE').seeders.min <= g('SUBSPLEASE').seeders.median && new Date(g('SUBSPLEASE').latest).toISOString().startsWith('2026-12-04'), [g('JUDAS').typicalSize, g('SUBSPLEASE').seeders, g('SUBSPLEASE').latest]);
  ok('discovery: partial groups show what they miss', g('ANOZU') && eqSet(g('ANOZU').missing, [1, 2, 3]), g('ANOZU') && g('ANOZU').missing);

  // ---------- another season never mixed in ----------
  const titles = all(P.planSeason(APO, an)).map((r) => r.title).concat([...an.byEpisode.values()].flat().map((r) => r.title));
  ok('season: none of season 2 (SubsPlease 44–48, S02E…) among the episodes', !titles.some((t) => /Hitorigoto - 4[0-8] \(|S02E/.test(t)), titles.filter((t) => /Hitorigoto - 4[0-8] \(|S02E/.test(t)));
  ok('season: season 2\'s batch (25-48) set aside as another season, not offered', an.skipped.some((s) => s.why === 'season' && /\(25-48\)/.test(s.title)) && !an.batches.length, an.batches.map((b) => b.title));
  ok('season: absolute numbers counted in this season (58 → 10)', an.byEpisode.get(10).some((r) => r.title.includes('Hitorigoto - 58 (1080p)')));
  ok('season: a season-3 name with the absolute number («S03E49») read as 1', an.byEpisode.get(1).some((r) => /S03E49/.test(r.title)));
  ok('season: specials of other seasons (S00E…) left out', an.skipped.some((s) => /S00E/.test(s.title)));

  // ---------- smart pick ----------
  const auto = P.planSeason(APO, apo, { group: 'auto' });
  ok('auto: one line for the whole season', auto.entries.length === 10 && new Set(auto.entries.map((e) => e.release.line)).size === 1 && auto.entries.every((e) => !e.flags.includes('otherGroup') && !e.flags.includes('otherLine')), auto.entries.map((e) => e.release.line));
  ok('auto: the full line with the most seeders (SubsPlease 1080p)', auto.primary.key === 'SUBSPLEASE|1080|avc', auto.primary.key);
  ok('auto: order — full coverage before more seeders', auto.order.findIndex((l) => l.key === 'ANOZU|1080|avc') > auto.order.findIndex((l) => l.key === 'VARYG|1080|avc'));
  ok('auto: totals are the picks\' sum', auto.totals.count === 10 && auto.totals.size === auto.entries.reduce((s, e) => s + e.release.size, 0) && auto.totals.size > 10 * 2 ** 30);
  const kAuto = P.planSeason(KUR, kur, {});
  ok('auto (Kuroneko): a line covering all 24 (VARYG), its sub-only releases kept over the November dual-audio re-run', kAuto.primary.groupKey === 'VARYG' && kAuto.entries.length === 24 && kAuto.entries.every((e) => e.release.groupKey === 'VARYG' && e.release.audio === 'sub'), kAuto.entries.map((e) => e.release.title.slice(0, 60)));
  const r720 = P.planSeason(APO, apo, { resolution: 720 });
  ok('resolution: 720 asked → a 720p line', r720.primary.resolution === 720 && r720.entries.every((e) => e.release.resolution === 720), r720.primary.key);

  // ---------- a group asked by hand ----------
  const varyg = P.planSeason(APO, apo, { group: 'varyg' });
  ok('manual: VARYG (any case) for every episode', varyg.entries.every((e) => e.release.groupKey === 'VARYG' && !e.flags.length || e.flags.every((f) => f === 'fixed')), varyg.entries.map((e) => [e.release.groupKey, e.flags]));
  ok('manual: one service and one audio across the season (CR, subtitled) though NF, MULTi and DUAL copies exist', new Set(varyg.entries.map((e) => `${e.release.service}|${e.release.audio}`)).size === 1 && varyg.entries[0].release.service === 'CR' && varyg.entries[0].release.audio === 'sub', varyg.entries.map((e) => e.release.title.slice(0, 80)));
  const erai = P.planSeason(APO, apo, { group: 'Erai' });
  ok('manual: «Erai» finds Erai-raws', erai.primary.groupKey === 'ERAIRAWS' && erai.entries.every((e) => e.group === 'Erai-raws'), erai.primary);

  // ---------- a hole filled from another group ----------
  const sp = P.planSeason(KUR, kur, { group: 'SubsPlease' });
  const e1 = sp.entries.find((e) => e.episode === 1);
  ok('hole: SubsPlease misses 1 here → taken from another group and flagged', e1 && e1.release.groupKey !== 'SUBSPLEASE' && e1.flags.includes('otherGroup'), e1 && [e1.release.title, e1.flags]);
  ok('hole: the rest SubsPlease, unflagged', sp.entries.filter((e) => e.episode > 1).every((e) => e.release.groupKey === 'SUBSPLEASE' && !e.flags.includes('otherGroup')));
  ok('hole: filled from the next line in order (a 1080p one)', e1.release.resolution === 1080, e1.release.line);

  // ---------- HEVC ----------
  const kH = P.planSeason(KUR, kur, { hevc: true });
  ok('hevc: an HEVC line picked (Erai-raws HEVC, the most episodes)', kH.primary.codec === 'hevc' && kH.primary.groupKey === 'ERAIRAWS', kH.primary.key);
  const noH = kH.entries.filter((e) => e.flags.includes('notHevc')).map((e) => e.episode);
  ok('hevc: episodes with no HEVC release at all fall back, flagged (1–5)', eqSet(noH, [1, 2, 3, 4, 5]) && kH.entries.filter((e) => !noH.includes(e.episode)).every((e) => e.release.codec === 'hevc'), noH);
  ok('hevc: nothing missing because of it', !kH.missing.length && kH.entries.length === 24);
  const aH = P.planSeason(APO, apo, { hevc: true });
  ok('hevc (Apothecary): every episode HEVC, one line', aH.entries.every((e) => e.release.codec === 'hevc' && !e.flags.includes('notHevc')) && new Set(aH.entries.map((e) => e.release.line)).size === 1, aH.primary.key);
  ok('hevc off: HEVC only a tie-break, not a filter', auto.primary.codec === 'avc');

  // ---------- v2 and REPACK over v1 ----------
  const sp49 = auto.entries.find((e) => e.episode === 1);
  ok('v2: SubsPlease 49v2 over 49, flagged fixed', /49v2 \(1080p\)/.test(sp49.release.title) && sp49.flags.includes('fixed') && !sp49.candidates.some((c) => /Hitorigoto - 49 \(1080p\)/.test(c.title)), sp49.candidates.map((c) => c.title.slice(0, 50)));
  const kan = P.analyze(KUR, kur);
  ok('v2: ASW 22v2 and 23v2 replace 22 and 23', [22, 23].every((n) => { const xs = kan.byEpisode.get(n).filter((r) => r.groupKey === 'ASW'); return xs.length === 1 && xs[0].version === 2; }));
  const th = P.planSeason(KUR, kur, { group: 'ToonsHub' }).entries.find((e) => e.episode === 23);
  ok('REPACK: ToonsHub 23 REPACK over 23', /S01E23 REPACK/.test(th.release.title) && th.release.version === 2, th.release.title);

  // ---------- batches ----------
  ok('batch: never an episode', [kAuto, sp, kH].every((p) => all(p).every((r) => !/batch|\(01-24\)|Season 0?1\)/i.test(r.title))));
  ok('batch: one covering all 24 offered instead', kAuto.batch && kAuto.batch.covers && /Batch|batch/.test(kAuto.batch.title), kAuto.batch && kAuto.batch.title);
  ok('batch: the asked group\'s own batch offered (SubsPlease 01-24)', sp.batch && sp.batch.groupKey === 'SUBSPLEASE' && sp.batch.from === 1 && sp.batch.to === 24, sp.batch && sp.batch.title);
  ok('batch: none for the airing season', auto.batch === null);

  // ---------- an episode set by hand ----------
  const judas3 = an.byEpisode.get(3).find((r) => r.groupKey === 'JUDAS');
  const man = P.planSeason(APO, apo, { perEpisode: { 3: judas3.id.toUpperCase(), 4: 'f'.repeat(40) } });
  const m3 = man.entries.find((e) => e.episode === 3);
  ok('override: episode 3 set to Judas, flagged manual and other group', m3.release.id === judas3.id && m3.flags.includes('manual') && m3.flags.includes('otherGroup'), m3.flags);
  ok('override: the rest unchanged; an unknown id ignored', man.entries.filter((e) => e.episode !== 3).every((e, i) => e.release.id === auto.entries.filter((x) => x.episode !== 3)[i].release.id));
  const v7 = varyg.entries.find((e) => e.episode === 7);
  ok('override: every episode keeps its candidates (the pick first, its own line next)', auto.entries.every((e) => e.candidates[0] === e.release && e.candidates.length > 5) && v7.candidates[1].line === v7.release.line, v7.candidates.slice(0, 3).map((c) => c.title.slice(0, 70)));

  // ---------- missing episodes ----------
  const miss = P.planSeason({ ...APO, aired: 12 }, apo, {});
  ok('missing: aired 12, found 10 → 11 and 12 reported', eqSet(miss.missing, [11, 12]) && miss.entries.length === 10 && miss.totals.count === 10, miss.missing);
  const juOnly = P.planSeason(KUR, kur.filter((r) => /^\[Judas\]/.test(r.title) && !/Batch/.test(r.title)), { group: 'Judas' });
  ok('missing: Judas only has 17–24 here → 1–16 missing', eqSet(juOnly.missing, range(1, 16)), juOnly.missing);

  // ---------- the search: the user's sources ----------
  // (Two sources and a broken one, as the provider layer answers: «Nyaa» with the saved feed, «Stand-in» with a release
  // of its own and a copy of one of Nyaa's, «Broken» failing.)
  const jobs = []; const one = kur.find((r) => /\[ToonsHub\].*S01E03 /.test(r.title));
  const own = { title: '[Lumen] Kuroneko to Majo no Kyoushitsu - 03 [1080p HEVC]', hash: 'c'.repeat(40), link: 'magnet:?xt=urn:btih:' + 'c'.repeat(40), size: 4e8, seeders: 3, leechers: 0, downloads: 0, accuracy: 'medium', provider: 'Stand-in' };
  const search = async (q) => { jobs.push(q); return { answers: [{ source: { id: 'nyaa', name: 'Nyaa' }, results: kur }, { source: { id: 'standin', name: 'Stand-in' }, results: q.episode === 3 ? [own, { ...one, provider: 'Stand-in' }] : [] }, { source: { id: 'broken', name: 'Broken' }, results: new Error('timed out') }] }; };
  const prog = [];
  const g1 = await P.gatherPool(KUR, { search, onProgress: (d, n) => prog.push([d, n]) }, ['HEVC', 'Erai']);
  ok('sources: every episode searched, the whole show once, each extra query with the name', jobs.filter((j) => !j.query && j.episode > 0).length === 24 && jobs.some((j) => j.episode === 0 && !j.query) && jobs.some((j) => j.query === 'HEVC Kuroneko to Majo no Kyoushitsu') && jobs.some((j) => j.query === 'Erai Kuroneko to Majo no Kyoushitsu') && g1.searches === 27, jobs.length);
  ok('sources: progress told after each search', prog.length === 27 && prog[26][0] === 27 && prog[26][1] === 27, prog.slice(-1));
  const tn = (id) => g1.sources.find((x) => x.id === id);
  ok('sources: each one\'s count (Nyaa every release once, Stand-in its own), the broken one noted', tn('nyaa').results === kur.length && tn('standin').results === 1 && tn('broken').failed === 'timed out' && !tn('broken').results, g1.sources);
  ok('sources: every release kept, a copy across two sources joined and both named', g1.pool.length === kur.length + 1 && g1.pool.find((r) => r.hash === one.hash).provider === 'Nyaa, Stand-in', g1.pool.length);
  ok('sources: the other source\'s own release reaches the episode\'s list', P.planSeason(KUR, g1.pool).entries.find((e) => e.episode === 3).candidates.some((c) => c.group === 'Lumen'));
  ok('sources → plan: all 24 planned', P.planSeason(KUR, g1.pool, { hevc: true }).entries.length === 24);
  const g2 = await P.gatherPool(KUR, { search, cap: 50 });
  ok('sources: at most `cap` from one source, marked capped', g2.sources.find((x) => x.id === 'nyaa').results === 50 && g2.sources.find((x) => x.id === 'nyaa').capped && !g2.sources.find((x) => x.id === 'standin').capped, g2.sources);
  jobs.length = 0; const g3 = await P.gatherPool(KUR, { search, episodes: false }, ['Erai-raws'], g1.pool);
  ok('sources: only the extra query when the episodes were searched; the pool kept', jobs.length === 1 && g3.pool.length === g1.pool.length, jobs);
  const g4 = await P.gatherPool(APO, { search: async () => ({ answers: [], none: true }) });
  ok('sources: none installed → said so, nothing found', g4.none && !g4.pool.length && !g4.sources.length, g4);
  const ac2 = new AbortController(); ac2.abort(); jobs.length = 0;
  ok('sources: stopped → nothing asked', !(await P.gatherPool(KUR, { search, signal: ac2.signal })).pool.length && !jobs.length);

  // ---------- the hand-off to the download entry ----------
  const anime = { id: 1, title: 'The Apothecary Diaries', synonyms: ['Kusuriya no Hitorigoto'], episodes: 24, nextAiring: { episode: 11 } };
  ok('show from AniList: names, season and offset from the index, aired = next − 1', JSON.stringify(await P.packShowOf(anime)) === JSON.stringify({ titles: ['The Apothecary Diaries', 'Kusuriya no Hitorigoto'], season: 3, offset: 48, episodes: 24, aired: 10 }));
  const calls = []; let live = 0, peak = 0; const progress = [];
  globalThis.__have = new Set([2]);
  globalThis.__add = async (a, r, ep, eps) => { live++; peak = Math.max(peak, live); await new Promise((res) => setTimeout(res, 5)); live--; if (ep === 7) throw new Error('engine'); calls.push({ a: a.id, hash: r.hash, ep, eps }); };
  const res = await P.downloadPlan(anime, auto, { onProgress: (d, t) => progress.push([d, t]) });
  ok('download: each pick handed to the entry with its episode, two at a time', calls.length === 8 && calls.every((c) => c.a === 1 && auto.entries.find((e) => e.episode === c.ep).release.raw.hash === c.hash) && peak === 2, [calls.length, peak]);
  ok('download: an episode had is skipped, a failure counted, progress told', res.total === 9 && res.queued === 8 && res.failed === 1 && res.skipped === 1 && progress.length === 9 && progress[8][0] === 9, res);
  const ac = new AbortController(); ac.abort(); calls.length = 0;
  ok('download: aborted before start → nothing added', (await P.downloadPlan(anime, auto, { signal: ac.signal })).queued === 0 && !calls.length);
  globalThis.__have = new Set([1, 2]); calls.length = 0;
  const br = await P.downloadBatch(anime, kAuto.batch, 24);
  ok('download: a batch handed over once, with the episodes not had', br.queued === 1 && calls.length === 1 && calls[0].ep === 0 && eqSet(calls[0].eps, range(3, 24)), calls[0]);

  // ---------- groups typed in order of preference ----------
  const pr1 = P.planSeason(APO, apo, { prefer: ['erai', 'VARYG', 'ToonsHub'] });
  ok('prefer: «erai» first → Erai-raws for every episode, told as the 1st choice', pr1.primary.groupKey === 'ERAIRAWS' && pr1.entries.every((e) => e.release.groupKey === 'ERAIRAWS') && pr1.preferred.index === 0 && !pr1.preferred.unknown.length, pr1.preferred);
  const pr2 = P.planSeason(APO, apo, { prefer: ['Nobody Subs', 'toons'] });
  ok('prefer: an unknown name skipped and reported, «toons» (part of a name) → ToonsHub as the 2nd choice', pr2.primary.groupKey === 'TOONSHUB' && pr2.preferred.index === 1 && eqSet(pr2.preferred.unknown, ['Nobody Subs']), pr2.preferred);
  const pr3 = P.planSeason(APO, apo, { prefer: ['AnoZu', 'Judas'] });
  ok('prefer: AnoZu first, its holes (1–3) from the 2nd choice Judas, flagged', pr3.primary.groupKey === 'ANOZU' && [1, 2, 3].every((n) => { const e = pr3.entries.find((x) => x.episode === n); return e.release.groupKey === 'JUDAS' && e.flags.includes('otherGroup'); }) && pr3.entries.filter((e) => e.episode > 3).every((e) => e.release.groupKey === 'ANOZU'), pr3.entries.map((e) => e.release.groupKey));
  const pr4 = P.planSeason(APO, apo, { prefer: ['Nobody Subs'] });
  ok('prefer: none of the typed groups releases it → the usual smart pick, index null', pr4.primary.key === auto.primary.key && pr4.preferred.index === null, pr4.preferred);
  ok('prefer: with HEVC asked, the typed group\'s HEVC line', P.planSeason(APO, apo, { prefer: ['Erai'], hevc: true }).primary.key.includes('hevc'));
  ok('prefer: a group chosen by hand wins over the typed list', P.planSeason(APO, apo, { prefer: ['Erai'], group: 'VARYG' }).primary.groupKey === 'VARYG');
  ok('prefer: no list → no «preferred» in the plan', auto.preferred === undefined);

  console.log(fails ? `\n${fails} FAILED` : '\nall ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

function eqSet(a, b) { return a.length === b.length && [...a].sort().join() === [...b].sort().join(); }
function range(a, b) { return Array.from({ length: b - a + 1 }, (_, i) => a + i); }
