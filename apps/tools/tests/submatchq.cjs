// node tests/submatchq.cjs — S4, how well a subtitle fits the video by its release (src/subs/releaseMatch.ts): the
// source family, group, episode, resolution, HDR and cut read from both names; the confidence and the percent bands
// that never overlap (exact 100, high 75–99, medium 50–74, low 20–49, incompatible 0–19); a different resolution never
// above 74 %; «Better match» only from «high» up; a track lined up to this video 100 %; a search kept ten minutes.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); } };
const load = (f) => { const o = esb.buildSync({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const m = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports, require); return m.exports; };
const store = {}; global.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
const R = load('subs/releaseMatch.ts');
const v = R.parseRelease('Show.S01E03.1080p.WEB-DL.DDP5.1.H.264-FLUX.mkv');
ok('parse: season, episode, 1080p, WEB-DL, group', v.season === 1 && v.episode === 3 && v.resolution === '1080p' && v.source === 'webdl' && v.group === 'FLUX', v);
ok('parse: a range S01E01-E02, 4K read as 2160p, a cut, HDR', R.parseRelease('Show.S01E01-E02.4K.HDR.Extended.BluRay').episodeEnd === 2 && R.parseRelease('Movie 4K UHD').resolution === '2160p' && R.parseRelease('Movie.Extended.Cut').edition.includes('extended') && R.parseRelease('x.DV.HDR').hdr.includes('dv'));
ok('bands: exact 100; high 75–99; medium 50–74; low 20–49; incompatible 0–19', R.compatibilityPercent('exact', 0) === 100 && R.compatibilityPercent('high', 0) === 75 && R.compatibilityPercent('high', 999) === 99 && R.compatibilityPercent('medium', 120) === 74 && R.compatibilityPercent('low', 0) === 20 && R.compatibilityPercent('incompatible', 999) === 19);
const S = R.streamTags({ release: 'Show.S01E03.1080p.WEB-DL.DDP5.1.H.264-FLUX.mkv' });
let a = R.releaseAffinity(S, 'Show.S01E03.1080p.WEB-DL-FLUX.srt'); ok('same group and episode: high, reasons said', a.confidence === 'high' && a.reasons.some((x) => x.k === 'rmGroup') && a.reasons.some((x) => x.k === 'rmEpisode'), a);
a = R.releaseAffinity(S, 'Show.S01E04.1080p.WEB-DL.srt'); ok('another episode: incompatible', a.confidence === 'incompatible' && a.reasons.some((x) => x.k === 'rmOtherEpisode'), a);
a = R.releaseAffinity(S, 'Show.S01E03.WEBRip.srt'); ok('WEBRip for a WEB-DL: medium (a close source)', a.confidence === 'medium' && a.sourceRank === 2, a);
a = R.releaseAffinity(S, 'Show.S01E03.BluRay.srt'); ok('Blu-ray for a WEB-DL: incompatible timing', a.confidence === 'incompatible', a);
a = R.releaseAffinity(S, 'Show.srt'); ok('no evidence: low, no reasons', a.confidence === 'low' && !a.reasons.length, a);
const rows = [{ id: 'a', text: 'Show.S01E03.720p.WEB-DL-FLUX.srt', external: true }, { id: 'b', text: 'Show.S01E03.1080p.WEB-DL-FLUX.srt', external: true }, { id: 'c', text: 'English', external: false }, { id: 'd', text: 'Show.srt', external: true }, { id: 'e', text: 'x', external: true, synced: true }];
const rk = R.rankByRelease(rows, S); const by = Object.fromEntries(rk.map((x) => [x.id, x]));
ok('ranked: the synced one first at 100 %, the same 1080p group next, the file\'s own not judged', rk[0].id === 'e' && by.e.percent === 100 && rk[1].id === 'b' && !by.c, rk.map((x) => [x.id, x.percent]));
ok('a different resolution never above 74 %; no evidence: no percent', by.a.percent <= 74 && by.d.percent === undefined, [by.a.percent, by.d.percent]);
ok('better match: the best from «high» up, none from «low»', R.bestMatch(rows.filter((x) => x.id !== 'e'), S)?.id === 'b' && R.bestMatch([rows[3]], S) === null);
ok('no stream tags: every external low, no percent', R.rankByRelease(rows, null).every((x) => x.id === 'e' ? x.percent === 100 : x.percent === undefined));
{ const T = (k) => ({ clsHI: 'Hearing impaired', clsHIShort: 'HI/SDH', clsForced: 'Forced', clsForeign: 'Foreign-only', clsMT: 'Machine-translated', clsMTShort: 'MT' })[k];
  // (S4, Harbor's subtitle-classification-labels test: order, full and compact words, nothing for none.)
  ok('classification labels in order: HI, forced, foreign-only, machine-translated', JSON.stringify(R.classLabels({ machineTranslated: true, foreignOnly: true, forced: true, hearingImpaired: true }, T).map((x) => x.kind)) === '["hearingImpaired","forced","foreignOnly","machineTranslated"]');
  ok('full words; compact «HI/SDH» and «MT»', JSON.stringify(R.classLabels({ hearingImpaired: true, machineTranslated: true }, T).map((x) => x.label)) === '["Hearing impaired","Machine-translated"]' && JSON.stringify(R.classLabels({ hearingImpaired: true, machineTranslated: true }, T, 'compact').map((x) => x.label)) === '["HI/SDH","MT"]');
  ok('no flags → no labels', R.classLabels({}, T).length === 0); }
const k = R.searchKey({ title: ' Show ', episode: 3, langs: ['ar'], sources: ['b', 'a'] }); ok('search key: words trimmed, sources sorted', k === R.searchKey({ title: 'show', episode: 3, langs: ['ar'], sources: ['a', 'b'] }));
R.keepSearch(k, [1], 1000); ok('a search kept ten minutes, then gone', JSON.stringify(R.cachedSearch(k, 1000 + 9 * 60000)) === '[1]' && R.cachedSearch(k, 1000 + R.SEARCH_TTL_MS) === null);
console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
