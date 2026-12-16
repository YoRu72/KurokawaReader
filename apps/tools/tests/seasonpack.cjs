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
  const { rss } = require('./support/seasonpackfeed.cjs');
  const P = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
  const apo = rss(xml.apo); const kur = rss(xml.kur);
  const all = (plan) => plan.entries.map((e) => e.release);

  // ---------- the feed ----------
  ok('feed: every item read', apo.length === (xml.apo.match(/<item>/g) || []).length && kur.length > 200, [apo.length, kur.length]);
  const sp58 = apo.find((r) => r.title.startsWith('[SubsPlease] Kusuriya no Hitorigoto - 58 (1080p)'));
  ok('feed: hash, magnet, size in GiB/MiB, seeders, date', sp58 && /^[a-f0-9]{40}$/.test(sp58.hash) && sp58.link.startsWith(`magnet:?xt=urn:btih:${sp58.hash}`) && Math.abs(sp58.size - 904.4 * 2 ** 20) < 2 ** 20 && sp58.seeders > 0 && sp58.date instanceof Date && sp58.date.getUTCFullYear() === 2026, sp58);
  ok('groups: by name, the scene-style end too', P.groupOf('Show S01E02 1080p CR WEB-DL AAC2.0 H.264-VARYG (Alt (2024) 2nd Season, Multi-Subs)') === 'VARYG' && P.groupOf('[Erai-raws] Show - 01 [1080p]') === 'Erai-raws' && P.groupOf('Show - 01 [1080p]') === undefined && P.groupOf('Show S01E01 1080p WEB-DL') === undefined);
  ok('groups: spellings that may be one group (no list of names)', P.groupKeyOf('Erai-raws') === 'ERAIRAWS' && P.sameGroupName('ERAI', 'ERAIRAWS') && P.sameGroupName('TOONSHUB', 'TOONSHUBS') && P.sameGroupName('HORRIBLE', 'HORRIBLESUBS') && P.sameGroupName('SUBSPLEASE', 'SUBSPLEASERAWS') && !P.sameGroupName('ANIME', 'ANIMETIME') && !P.sameGroupName('ASW', 'ASWANIME'));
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
  ok('auto: the best-scored line, a full 1080p H.264 one (HEVC not asked)', auto.primary.key === P.rankLines(auto.lines, auto.scores)[0].key && auto.primary.covered.length === 10 && auto.primary.resolution === 1080 && auto.primary.codec === 'avc', auto.primary.key);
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
  const sp49 = P.planSeason(APO, an, { group: 'SubsPlease' }).entries.find((e) => e.episode === 1);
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

  // ---------- what is included: episodes and a pack's files chosen before anything starts ----------
  { const calls2 = []; globalThis.__add = async (a, r, ep, eps, o) => { calls2.push({ ep, eps, o }); };
    globalThis.__have = new Set([2]);
    const r1 = await P.downloadPlan(anime, auto, { only: [1, 3, 4] });
    ok('choose: only the episodes turned on are handed over (2 had, 5–10 off)', r1.queued === 3 && eqSet(calls2.map((c) => c.ep), [1, 3, 4]), calls2.map((c) => c.ep));
    // A pack of 12, its files read: «Show - 01..12», an NCOP, an .ass beside 03, a note, another season's file.
    const SH2 = { titles: ['Test Show'], season: 1, episodes: 12, aired: 12 };
    const files = [...range(1, 12).map((n) => ({ index: n - 1, path: `[Alpha] Test Show (01-12)/[Alpha] Test Show - ${String(n).padStart(2, '0')} [1080p].mkv`, size: 1000 + n })),
      { index: 12, path: '[Alpha] Test Show (01-12)/Extras/[Alpha] Test Show - NCOP1 [1080p].mkv', size: 50 },
      { index: 13, path: '[Alpha] Test Show (01-12)/[Alpha] Test Show - 03 [1080p].ass', size: 5 },
      { index: 14, path: '[Alpha] Test Show (01-12)/readme.txt', size: 1 },
      { index: 15, path: '[Alpha] Test Show (01-12)/[Alpha] Test Show S02E01 [1080p].mkv', size: 900 }];
    const fs = P.packFiles(files, SH2); const have = new Set([1]); const c = { off: new Set([4]), files: new Map() };
    ok('pack: files matched to episodes (12 episodes, the NCOP an extra, another season\'s file none)', fs.slice(0, 12).every((f, i) => f.video && JSON.stringify(f.eps) === `[${i + 1}]`) && fs[12].extra && !fs[12].eps.length && fs[13].sub && !fs[14].video && !fs[15].eps.length, fs.map((f) => [f.index, f.eps, f.extra]));
    ok('pack: at first every episode not had (1) and not turned off (4); extras and other files out', eqSet(fs.filter((f) => P.fileOn(f, c, have)).map((f) => f.index), [1, 2, 4, 5, 6, 7, 8, 9, 10, 11]));
    ok('pack: the files handed over — chosen videos and the subtitle beside 03', eqSet(P.chosenFiles(fs, c, have), [1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 13]) && eqSet(P.chosenEps(fs, 1, 12, c, have), [2, 3, 5, 6, 7, 8, 9, 10, 11, 12]));
    c.files.set(12, true); c.files.set(2, false);
    ok('pack: a file set by hand wins (NCOP on, 03 off → its subtitle out too)', eqSet(P.chosenFiles(fs, c, have), [1, 4, 5, 6, 7, 8, 9, 10, 11, 12]));
    ok('pack: a file had is never on, even set by hand', (c.files.set(0, true), !P.fileOn(fs[0], c, have)));
    ok('pack: its list not read → the episodes by number', eqSet(P.chosenEps(null, 1, 6, { off: new Set([3]), files: new Map() }, have), [2, 4, 5, 6]));
    const pr = P.prioritiesForEps(files, SH2, [2, 3]);
    ok('pack read later: the choice by episode → priorities (02, 03 and its subtitle)', pr && pr.length === 16 && eqSet(pr.map((v, i) => v ? i : -1).filter((i) => i >= 0), [1, 2, 13]), pr);
    ok('pack read later: no file of those episodes → nothing changed (null)', P.prioritiesForEps(files, SH2, [40]) === null && P.prioritiesForEps(files.slice(0, 1), SH2, [1]) === null);
    // The batch handed to the entry: its files when known, else held.
    globalThis.__have = new Set([1]); calls2.length = 0;
    const bb = { ...kAuto.batch };
    await P.downloadBatch(anime, bb, 12, { eps: [2, 3, 5], files: [1, 2, 4, 13] });
    await P.downloadBatch(anime, bb, 12, { eps: [1, 2, 3] });
    const r0 = await P.downloadBatch(anime, bb, 12, { eps: [], files: [] });
    ok('batch: the chosen files handed over; unknown files → held with the episodes (had dropped); nothing chosen → nothing', calls2.length === 2 && JSON.stringify(calls2[0].o) === '{"files":[1,2,4,13]}' && eqSet(calls2[0].eps, [2, 3, 5]) && calls2[1].o.hold === true && eqSet(calls2[1].eps, [2, 3]) && r0.total === 0, calls2);
    // The hold: a stubbed engine; the files arrive while paused → the choice applied, then started.
    const mkEng = () => { const subs = new Set(); const log = []; return { log, emit: (ts) => subs.forEach((f) => f(ts)), onChange: (f) => { subs.add(f); return () => subs.delete(f); }, setFiles: async (id, p) => { log.push(['setFiles', id, p.join('')]); }, resume: async (id) => { log.push(['resume', id]); } }; };
    const tk = (files) => [{ id: 'k1', state: files.length ? 'paused' : 'metadata', files: files.map((f) => ({ ...f, done: 0, priority: 1 })) }];
    const e1 = mkEng(); const h1 = P.holdForFiles(e1, 'k1', (xs) => P.prioritiesForEps(xs, SH2, [2, 3]), { wait: 5000 });
    e1.emit(tk([])); e1.emit(tk(files));
    ok('hold: files known while paused → set first, then started (never the whole)', await h1 && JSON.stringify(e1.log) === JSON.stringify([['setFiles', 'k1', '0110000000000100'], ['resume', 'k1']]), e1.log);
    const e2 = mkEng(); const h2 = P.holdForFiles(e2, 'k1', (xs) => P.prioritiesForEps(xs, SH2, [5]), { wait: 30 });
    e2.emit(tk([])); await new Promise((r) => setTimeout(r, 60)); e2.emit(tk(files));
    ok('hold: an engine that fetches nothing while paused is started after the wait; the choice applied when the files come', await h2 && JSON.stringify(e2.log.map((x) => x[0])) === '["resume","setFiles"]' && e2.log[1][2] === '0000100000000000', e2.log);
    const e3 = mkEng(); const h3 = P.holdForFiles(e3, 'k1', () => null, { wait: 5000 }); e3.emit(tk([])); e3.emit([]);
    ok('hold: the download removed meanwhile → given up, nothing sent', (await h3) === false && !e3.log.length, e3.log);
    // aria2 (the computer's engine): the paused magnet is a metadata step with one empty «[METADATA]» file; once resumed
    // it is followed by the real download under another id (same hash) and the step leaves the list.
    const H = 'ab'.repeat(20); const e4 = mkEng(); const h4 = P.holdForFiles(e4, 'g1', (xs) => P.prioritiesForEps(xs, SH2, [2, 3]), { wait: 30 });
    e4.emit([{ id: 'g1', state: 'paused', infoHash: H, source: { magnet: 'magnet:?xt=urn:btih:' + H }, files: [{ index: 0, path: '[METADATA]' + H, size: 0, done: 0, priority: 1 }] }]);
    await new Promise((r) => setTimeout(r, 60));
    e4.emit([{ id: 'g2', state: 'downloading', infoHash: H, source: { magnet: 'magnet:?xt=urn:btih:' + H }, files: files.map((f) => ({ ...f, done: 0, priority: 1 })) }]);
    ok('hold (aria2): the metadata step is not taken for the files; the follower (new id, same hash) gets the choice', await h4 && JSON.stringify(e4.log) === JSON.stringify([['resume', 'g1'], ['setFiles', 'g2', '0110000000000100'], ['resume', 'g2']]), e4.log); }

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

  // ---------- the score, factor by factor (made-up releases of one show) ----------
  const SH = { titles: ['Test Show'], season: 1, episodes: 12, aired: 12 }; const AIR = { titles: ['Test Show'], season: 1, episodes: 12, aired: 6 };
  let hn = 0; const MB = 2 ** 20;
  const mk = (grp, ep, o = {}) => { const h = (++hn).toString(16).padStart(40, '0'); const res = o.res ?? 1080;
    return { title: o.title ?? `[${grp}] Test Show - ${String(ep).padStart(2, '0')} (${res}p)${o.codec === 'hevc' ? ' [HEVC]' : ''}${o.extra ? ' ' + o.extra : ''}`, hash: h, link: 'magnet:?xt=urn:btih:' + h, size: Math.round((typeof o.size === 'function' ? o.size(ep) : o.size ?? 1400) * MB), seeders: o.seeders ?? 80, leechers: 0, downloads: 0, accuracy: 'medium', provider: 'Nyaa', ...(o.date ? { date: new Date(o.date(ep)) } : {}), ...(o.trusted ? { trusted: true } : {}) }; };
  const run = (grp, eps, o) => eps.map((ep) => mk(grp, ep, o));
  const sc = (show, pool, o = {}) => { const p = P.planSeason(show, pool, o); return { p, s: (k) => p.scores.get(p.lines.find((l) => l.groupKey === k)?.key) }; };
  { const { p, s } = sc(SH, [...run('Alpha', range(1, 12), { seeders: 15 }), ...run('Beta', range(1, 11), { seeders: 900 })]);
    ok('score: coverage dominates — all 12 at 15 seeders over 11 of 12 at 900', p.primary.groupKey === 'ALPHA' && s('ALPHA').parts.coverage > s('BETA').parts.coverage + 10 && s('ALPHA').notes.includes('all'), [s('ALPHA').total, s('BETA').total]); }
  { const { s } = sc(SH, [...run('Sixty', range(1, 12), { seeders: 60 }), ...run('SixHundred', range(1, 12), { seeders: 600 }), ...run('Two', range(1, 12), { seeders: 2 })]);
    ok('score: health saturates — 600 seeders barely above 60, 2 far below', s('SIXHUNDRED').parts.health - s('SIXTY').parts.health < 1.5 && s('SIXTY').parts.health - s('TWO').parts.health > 10 && s('TWO').notes.includes('weak') && s('SIXTY').notes.includes('seeded'), [s('TWO').parts.health, s('SIXTY').parts.health, s('SIXHUNDRED').parts.health]); }
  { const { p, s } = sc(SH, [...run('Lean', range(1, 12), { size: 700, seeders: 90 }), ...run('Fat', range(1, 12), { size: 1400, seeders: 300 }), ...run('Mid', range(1, 12), { size: 1300, seeders: 90 })]);
    ok('score: size — once well seeded, the smaller of one resolution and codec wins', p.primary.groupKey === 'LEAN' && s('LEAN').parts.size > s('FAT').parts.size && s('LEAN').notes.includes('small'), [s('LEAN').parts.size, s('FAT').parts.size]); }
  { const { s } = sc(SH, [...run('LeanDry', range(1, 12), { size: 700, seeders: 1 }), ...run('Fat', range(1, 12), { size: 1400, seeders: 1 }), ...run('Mid', range(1, 12), { size: 1300, seeders: 1 })]);
    ok('score: size — barely seeded, being small earns almost nothing', s('LEANDRY').parts.size < 1, s('LEANDRY').parts.size); }
  { const { s } = sc(SH, [...run('Stub', range(1, 12), { size: 120 }), ...run('Norm', range(1, 12)), ...run('Norm2', range(1, 12), { size: 1350 }), ...run('Huge', range(1, 12), { size: 6000 })]);
    ok('score: an absurdly small or large line flagged and marked down', s('STUB').notes.includes('tiny') && s('STUB').parts.size < 0 && s('HUGE').notes.includes('huge') && s('HUGE').parts.size < 0, [s('STUB').notes, s('HUGE').notes]); }
  { const src = (w) => (ep) => `[${w}G] Test Show - ${String(ep).padStart(2, '0')} [${w} 1080p]`;
    const { s } = sc(SH, ['BD', 'WEB-DL', 'WEBRip', 'HDTV'].flatMap((w) => range(1, 12).map((ep) => mk('', ep, { title: src(w)(ep) }))));
    const v = ['BDG', 'WEBDLG', 'WEBRIPG', 'HDTVG'].map((k) => s(k).parts.source);
    ok('score: source — BD > WEB-DL > WEBRip > HDTV', v[0] > v[1] && v[1] > v[2] && v[2] > v[3] && s('BDG').notes.includes('bd'), v); }
  { const { s } = sc(SH, [...run('Even', range(1, 12)), ...run('Jumpy', range(1, 12), { size: (ep) => (ep % 2 ? 400 : 2400) })]);
    ok('score: consistency — steady sizes over jumpy ones', s('EVEN').parts.consistency > s('JUMPY').parts.consistency + 3 && s('EVEN').notes.includes('steady') && s('JUMPY').notes.includes('uneven'), [s('EVEN').parts.consistency, s('JUMPY').parts.consistency]); }
  { const t0 = Date.UTC(2026, 9, 2, 15); const weekly = (ep) => t0 + (ep - 1) * 7 * 864e5 + 3600e3; const dump = () => t0 + 60 * 864e5;
    const { s } = sc(AIR, [...run('Weekly', range(1, 6), { date: weekly }), ...run('Dump', range(1, 6), { date: dump }), ...run('Behind', range(1, 5), { date: weekly })]);
    ok('score: cadence — every week beats all at once; the latest missing told', s('WEEKLY').parts.cadence > s('DUMP').parts.cadence + 3 && s('WEEKLY').notes.includes('weekly') && s('BEHIND').notes.includes('behind') && s('BEHIND').parts.cadence < s('WEEKLY').parts.cadence, [s('WEEKLY').parts.cadence, s('DUMP').parts.cadence, s('BEHIND').parts.cadence]);
    const air = Object.fromEntries(range(1, 6).map((ep) => [ep, t0 + (ep - 1) * 7 * 864e5]));
    const { s: s2 } = sc({ ...AIR, airDates: air }, [...run('Fast', range(1, 6), { date: weekly }), ...run('Slow', range(1, 6), { date: (ep) => weekly(ep) + 4 * 864e5 })]);
    ok('score: cadence — soon after the air date beats days late', s2('FAST').parts.cadence > s2('SLOW').parts.cadence + 3 && s2('FAST').notes.includes('fast'), [s2('FAST').parts.cadence, s2('SLOW').parts.cadence]);
    ok('score: a finished show has no cadence part', sc(SH, run('Weekly', range(1, 12), { date: weekly })).s('WEEKLY').parts.cadence === 0); }
  { const pool = [...run('Plain', range(1, 12)), ...run('Multi', range(1, 12), { extra: '[Multi-Subs]' }), ...run('Dual', range(1, 12), { extra: '[Dual Audio]' }), ...run('Dubbed', range(1, 12), { extra: '[English Dub]' })];
    const fr = sc(SH, pool, { subLangs: ['fr'] }).s; const none = sc(SH, pool, {}).s;
    ok('score: languages — French subtitles wanted → multi-subs ahead; no wish → no difference', fr('MULTI').parts.langs > fr('PLAIN').parts.langs && fr('MULTI').notes.includes('multiSubs') && none('MULTI').parts.langs === none('PLAIN').parts.langs, [fr('MULTI').parts.langs, fr('PLAIN').parts.langs]);
    const en = sc(SH, pool, { audioLangs: ['en'] }).s; const ja = sc(SH, pool, { audioLangs: ['ja'] }).s;
    ok('score: audio — English audio wanted → dual audio ahead; Japanese → the dub behind', en('DUAL').parts.langs > en('PLAIN').parts.langs && en('DUAL').notes.includes('dual') && ja('DUBBED').parts.langs < ja('PLAIN').parts.langs, [en('DUAL').parts.langs, ja('DUBBED').parts.langs]); }
  { const { s } = sc(SH, [...run('Vouched', range(1, 12), { trusted: true }), ...run('Unknown', range(1, 12))]);
    ok('score: an uploader the source marks trusted counts a little', s('VOUCHED').parts.trust === 3 && s('UNKNOWN').parts.trust === 0 && s('VOUCHED').notes.includes('trusted')); }
  { const pool = [...run('Avc', range(1, 12)), ...run('Hev', range(1, 12), { codec: 'hevc', size: 500 })];
    ok('score: wishes — HEVC asked → the HEVC line; not asked → H.264', sc(SH, pool, { hevc: true }).p.primary.groupKey === 'HEV' && sc(SH, pool, {}).p.primary.groupKey === 'AVC'); }
  { const pool = [...run('Alpha', range(1, 12), { seeders: 90 }), ...run('Gamma', range(1, 12), { seeders: 80 })];
    const before = sc(SH, pool).p; const after = sc(SH, pool, { learned: ['GAMMA'] });
    ok('learned: a group taken before gets a modest bonus and is picked when close', before.primary.groupKey === 'ALPHA' && after.p.primary.groupKey === 'GAMMA' && after.s('GAMMA').parts.learned === 6 && after.s('GAMMA').notes.includes('learned'), [before.primary.groupKey, after.p.primary.groupKey]);
    const far = sc(SH, [...run('Alpha', range(1, 12), { seeders: 90 }), ...run('Gamma', range(1, 8), { seeders: 80 })], { learned: ['gamma'] }).p;
    ok('learned: … but never over a line with the whole season', far.primary.groupKey === 'ALPHA'); }

  // ---------- spellings learned from the pool ----------
  { const an2 = P.analyze(SH, [...run('Erai-raws', range(1, 6)), ...run('Erai', range(7, 12)), ...run('ToonsHub', range(1, 6)), ...run('ToonsHubs', range(7, 12)), ...run('Anime', range(1, 12)), ...run('AnimeTime', range(1, 12)),
      ...run('Moon', range(1, 12)), ...run('MoonSubs', [3], { size: 900 })]);
    const gk = an2.groups.map((x) => x.key).sort();
    ok('learn: «Erai» and «Erai-raws» one group covering 1–12 (no list of names)', an2.groups.some((x) => x.key === 'ERAIRAWS' && x.covered.length === 12 && eqSet(x.keys, ['ERAI', 'ERAIRAWS'])), gk);
    ok('learn: «ToonsHub» and «ToonsHubs» one group', an2.groups.some((x) => x.covered.length === 12 && eqSet(x.keys, ['TOONSHUB', 'TOONSHUBS'])), gk);
    ok('learn: «Anime» and «AnimeTime» share a beginning only → two groups', gk.includes('ANIME') && gk.includes('ANIMETIME'), gk);
    ok('learn: «Moon» and «MoonSubs» both release episode 3 in 1080p as different files → two groups', gk.includes('MOON') && gk.includes('MOONSUBS'), gk);
    ok('learn: typed «Erai» finds the joined group', eqSet(P.groupsMatching('Erai', an2.groups), ['ERAIRAWS']) && eqSet(P.groupsMatching('erai-raws', an2.groups), ['ERAIRAWS'])); }

  // ---------- the season composed from the fewest lines ----------
  { const p = P.planSeason(SH, [...run('Alpha', range(1, 9)), ...run('Beta', [10, 12]), ...run('Gamma', range(10, 12)), ...run('Alpha', range(10, 12), { res: 720 })]);
    ok('compose: 1–9 from Alpha, 10–12 from one other line of the same quality (one switch, not two)', p.segments.length === 2 && p.segments[0].groupKey === 'ALPHA' && p.segments[0].to === 9 && p.segments[1].groupKey === 'GAMMA' && p.segments[1].from === 10 && p.segments[1].to === 12, p.segments);
    const p2 = P.planSeason(SH, [...run('Alpha', range(1, 9)), ...run('Alpha', range(10, 12), { res: 720 }), ...run('Delta', range(10, 12), { res: 480 })]);
    ok('compose: no same-quality line → the same group\'s other line before another group', p2.segments.length === 2 && p2.segments[1].groupKey === 'ALPHA' && p2.entries.find((e) => e.episode === 11).flags.includes('otherLine'), p2.segments);
    const p3 = P.planSeason(SH, [...run('Alpha', range(1, 12).filter((n) => n !== 5)), ...run('Beta', [5, 6]), ...run('Gamma', [5])]);
    ok('compose: a single hole filled, then straight back to the main line', p3.segments.map((x) => `${x.from}-${x.to}`).join() === '1-4,5-5,6-12' && p3.entries.find((e) => e.episode === 6).release.groupKey === 'ALPHA', p3.segments); }
  { const bt = mk('Alpha', 0, { title: '[Alpha] Test Show (01-08) (1080p) [Batch]', size: 9000 }); bt.type = 'batch';
    const p = P.planSeason(SH, [bt, ...run('Beta', range(1, 12))]);
    ok('batch + singles: a batch of 1–8 and 9–12 one by one offered', p.batch === null && p.batchPlus && p.batchPlus.batch.to === 8 && eqSet(p.batchPlus.singles, [9, 10, 11, 12]) && p.batchPlus.size === bt.size + 4 * 1400 * MB, p.batchPlus && [p.batchPlus.batch.title, p.batchPlus.singles]);
    ok('batch + singles: not offered when a later episode is missing', P.planSeason(SH, [bt, ...run('Beta', [9, 10, 11])]).batchPlus === null); }

  // ---------- the real-title corpus: groups joined and split, against the old fixed spelling table ----------
  { const OLD = { ERAI: 'ERAIRAWS', ERAIRAW: 'ERAIRAWS', HORRIBLE: 'HORRIBLESUBS', SUBSPLEASERAWS: 'SUBSPLEASE', TOONSHUBS: 'TOONSHUB', ANIMETIMES: 'ANIMETIME' };
    const corpus = require('./data/nyaa-titles.json').map(([title, x]) => ({ title, show: x.title, episode: x.episode ?? undefined, resolution: Number.parseInt(x.resolution) || 0, codec: /hevc|x265|h\.?265/i.test(title) ? 'hevc' : 'avc', id: title, size: 0, groupKey: P.groupKeyOf(x.group ?? P.groupOf(title)) })).filter((x) => x.groupKey);
    const newKey = new Map(); for (const show of new Set(corpus.map((x) => x.show))) { const m = P.learnGroups(corpus.filter((x) => x.show === show)); for (const [k, v] of m) newKey.set(`${show}|${k}`, v); }
    const pairs = (f) => { const s = new Set(); for (const a of corpus) for (const b of corpus) if (a.show === b.show && a.groupKey < b.groupKey && f(a) === f(b)) s.add(`${a.show}: ${a.groupKey}+${b.groupKey}`); return s; };
    const was = pairs((x) => OLD[x.groupKey] ?? x.groupKey); const now = pairs((x) => newKey.get(`${x.show}|${x.groupKey}`));
    const joined = [...now].filter((x) => !was.has(x)); const split = [...was].filter((x) => !now.has(x));
    console.log(`     corpus: ${corpus.length} titles, ${new Set(corpus.map((x) => x.groupKey)).size} spellings; newly joined ${joined.length} ${JSON.stringify(joined)}, newly split ${split.length} ${JSON.stringify(split)}`);
    ok('corpus: no two different groups of one show joined', !joined.length, joined); }

  console.log(fails ? `\n${fails} FAILED` : '\nall ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

function eqSet(a, b) { return a.length === b.length && [...a].sort().join() === [...b].sort().join(); }
function range(a, b) { return Array.from({ length: b - a + 1 }, (_, i) => a + i); }
