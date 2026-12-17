// node tests/dualsubs.cjs — S9, dual subtitles as Harbor's (use-secondary-sub.ts): the second track chosen for the
// second language — never the main one, a picture subtitle or a forced (signs) track —; a «2nd» choice held to the same
// rule; mpv's rows for the second (place, size, visibility); the old prefs folded in; the old tick-two-slots code and
// its strings gone. Pure (no browser).
const path = require('node:path'); const fs = require('node:fs'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); if (!c) fails++; };
const ls = {}; global.localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } };
const load = (f) => { const o = esb.buildSync({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const m = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports, require); return m.exports; };
const D = load('player/secondSub.ts');
const tr = [
  { id: 'mpv:1', lang: 'ara', title: 'Full', codec: 'ass' },
  { id: 'mpv:2', lang: 'eng', title: 'Signs', codec: 'ass', forced: true },
  { id: 'mpv:3', lang: 'eng', title: 'Full', codec: 'subrip', default: true },
  { id: 'mpv:4', lang: 'eng', title: 'PGS', codec: 'hdmv_pgs_subtitle' },
  { id: 'page:fr.srt:9', lang: 'fr', name: 'fr.srt', cues: 10 },
];
ok('auto: the second language\'s full text track (not forced, not a picture)', D.wantedSecond(tr, 'auto', 'en', 'mpv:1') === 'mpv:3');
ok('auto: no language set → none', D.wantedSecond(tr, 'auto', '', 'mpv:1') === null);
ok('auto: nothing on as the main → none', D.wantedSecond(tr, 'auto', 'en', null) === null);
ok('auto: never the main one itself', D.wantedSecond(tr, 'auto', 'en', 'mpv:3') === null);
ok('auto: no track in that language → none (never a fallback to the default)', D.wantedSecond(tr, 'auto', 'ja', 'mpv:1') === null);
ok('auto: a page track in the language', D.wantedSecond(tr, 'auto', 'fr', 'mpv:1') === 'page:fr.srt:9');
ok('«2nd» chosen: that track', D.wantedSecond(tr, 'page:fr.srt:9', 'en', 'mpv:1') === 'page:fr.srt:9');
ok('«2nd» chosen: a picture subtitle refused', D.wantedSecond(tr, 'mpv:4', 'en', 'mpv:1') === null);
ok('«2nd» chosen: the main one refused', D.wantedSecond(tr, 'mpv:1', 'en', 'mpv:1') === null);
ok('«2nd» cleared: none, whatever the language', D.wantedSecond(tr, null, 'en', 'mpv:1') === null);
ok('auto: the reader\'s «Never auto-select» words skip a track', D.wantedSecond(tr, 'auto', 'en', 'mpv:1', ['full']) === null && D.wantedSecond([...tr, { id: 'mpv:5', lang: 'eng', title: 'Dialogue', codec: 'ass' }], 'auto', 'en', 'mpv:1', ['full']) === 'mpv:5');
const rows = (o, pos, size, vis) => Object.fromEntries(D.secondRows({ lang: 'en', place: 'top', scale: 0.85, ...o }, pos, size, vis));
ok('mpv: top → secondary-sub-pos 0', rows({}, 100, 100)['secondary-sub-pos'] === '0');
ok('mpv: above the main line → main place − 8 (kept in 0–100)', rows({ place: 'above' }, 95, 100)['secondary-sub-pos'] === '87' && rows({ place: 'above' }, 140, 100)['secondary-sub-pos'] === '100');
ok('mpv: size relative to the main size', rows({ scale: 1.2 }, 100, 150)['secondary-sub-scale'] === '1.8');
ok('mpv: hidden while popped out', rows({}, 100, 100, false)['secondary-sub-visibility'] === 'no');
// The old prefs folded in.
ls['kt.player'] = JSON.stringify({ sub2Pos: 20, sub2Size: 30, subsAtOnce: 2, subSize: 120 });
const P = load('player/prefs.ts'); const SP = load('player/subPrefs.ts');
const kept = JSON.parse(ls['kt.player']); const sp = JSON.parse(ls['kt.player.subs.v1'] || '{}');
ok('migration: place ≤ 50 → top; size 30 % → 0.4 (the lowest); old keys gone; others kept', sp.second?.place === 'top' && sp.second?.scale === 0.4 && !('sub2Pos' in kept) && !('subsAtOnce' in kept) && kept.subSize === 120 && P.getPrefs().subSize === 120, { sp, kept });
ok('migration: once — a second load leaves the second as it is', (() => { ls['kt.player.subs.v1'] = JSON.stringify({ second: { lang: 'ar', place: 'above', scale: 1 } }); return !SP.foldLegacy({ subSize: 100 }) && JSON.parse(ls['kt.player.subs.v1']).second.lang === 'ar'; })());
ok('defaults: off, at the top, 85 %', JSON.stringify(SP.SUB_PREFS_DEFAULT.second) === JSON.stringify({ lang: '', place: 'top', scale: 0.85 }));
// Leftovers.
const code = ['player/subtitles.ts', 'player/subSelect.ts', 'player/panel.ts', 'views/settings.ts', 'player/pc/subPanel.ts', 'player/player.ts', 'player/subStyle.ts', 'player/engine.ts'].map((f) => fs.readFileSync(path.join(SRC, f), 'utf8')).join('\n');
ok('no old code: toggleSlots, tapSlot, subsAtOnce, sub2Pos, sub2Size, --sub2-lift', !/toggleSlots|tapSlot|subsAtOnce|sub2Pos|sub2Size/.test(code) && !/--sub2-lift|--sub2-size/.test(fs.readFileSync(path.join(SRC, 'styles', 'anime.css'), 'utf8')));
for (const l of ['en', 'ar', 'ja', 'ko', 'zh']) { const s = fs.readFileSync(path.join(SRC, 'i18n', `${l}.ts`), 'utf8'); ok(`${l}: old strings gone, «Dual subtitles» there`, !/\b(subsAtOnce|subsAtOnceHint|sub2Position|sub2Size|psSecondSub|psSecondSubHint):/.test(s) && /\bdualTitle:/.test(s) && /\bdualAbove:/.test(s)); }
// (S11) The settings page shaped like Harbor's: its sections, the duplicates gone.
{ const panel = fs.readFileSync(path.join(SRC, 'player/panel.ts'), 'utf8'); const st = fs.readFileSync(path.join(SRC, 'views/settings.ts'), 'utf8');
  ok('S11: Player → Subtitles has «Dual subtitles», «Choosing a track», «Turning them on», styled subtitles, the sync indicator, auto-sync and «Reset subtitle style»', /export function subtitleSections/.test(panel) && ['dualRows', "'choosing'", "'turning'", 'assModeRows', "'pill'", 'autoSyncRows', "'reset'"].every((k) => panel.includes(k)) && /m\.subtitleSections\(\)/.test(st));
  ok('S11: the duplicates gone — the language list and the automatic search (the Subtitles card\'s) and the old choice rows', !/subLangRows|subChoiceRows/.test(panel + st) && !/sw\(t\('autoSubs'\)/.test(panel));
  ok('S11: «Reset subtitle style» never resets the font choice', !/'subFont'/.test(panel.slice(panel.indexOf('Reset subtitle style'), panel.indexOf("t('subResetStyle'))")))); }
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
