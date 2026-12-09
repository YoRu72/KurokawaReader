// node tests/subsdh.cjs — S3, sound descriptions hidden (src/player/sdh.ts), ported from Harbor's subtitle-sdh-filter:
// [..] and shouted (..) go, ALL-CAPS «NAME:» labels go, lines left empty go; non-Latin text (Arabic first) is never
// touched, nor forced or foreign-only tracks or non-Latin languages; the drawn cue keeps its italics; the player
// applies it at draw time (the parsed cues are not changed) and mpv gets only the safe sub-filter-sdh.
const path = require('node:path'); const fs = require('node:fs'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const eq = (a, b, n) => { if (a === b) passes++; else { fails++; console.log(`FAIL ${n ?? ''} ${JSON.stringify(a)} !== ${JSON.stringify(b)}`); } }; const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); } };
const load = (f) => { const o = esb.buildSync({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const m = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports, require); return m.exports; };
const { stripSdhText: s, sdhFilterAllowed, stripSdhCue, isSdhTrack } = load('player/sdh.ts');
// bracketed sound descriptions go, but only in latin script
eq(s('[door creaks]'), ''); eq(s('[DOOR CREAKS]'), ''); eq(s('[скрип двери]'), '[скрип двери]'); eq(s('[موسيقى حزينة]'), '[موسيقى حزينة]'); eq(s('[הדלת חורקת]'), '[הדלת חורקת]'); eq(s('[歌詞]'), '[歌詞]');
eq(s('[music] [more]'), ''); eq(s('- [door slams]'), ''); eq(s('[door creaks] {whispered dialogue}'), '{whispered dialogue}'); eq(s('[a] mid [b] line'), 'mid line');
// all-caps latin speaker labels go, nothing else ending in a colon does
eq(s('JOHN: I told you so.'), 'I told you so.'); eq(s('JOHN AND MARY: hello'), 'hello'); eq(s('MAN #2: over here'), 'over here'); eq(s('- JOHN: Hi.'), '- Hi.'); eq(s('MAN: (angrily) Get out!'), '(angrily) Get out!');
eq(s('john: lowercase speaker'), 'john: lowercase speaker'); eq(s('Dr. Smith: hello there'), 'Dr. Smith: hello there'); eq(s('Note: bring the keys.'), 'Note: bring the keys.'); eq(s('Meet me at 10:30 tonight.'), 'Meet me at 10:30 tonight.'); eq(s('Visit https://example.org now.'), 'Visit https://example.org now.');
// shouting is not a speaker label; non-latin labels survive
eq(s('STOP THE CAR RIGHT NOW'), 'STOP THE CAR RIGHT NOW'); eq(s('NASA sent a probe.'), 'NASA sent a probe.'); eq(s('НЕТ! Я НЕ ПОЙДУ!'), 'НЕТ! Я НЕ ПОЙДУ!');
eq(s('أحمد: أين أنت؟'), 'أحمد: أين أنت؟'); eq(s('МАША: Привет'), 'МАША: Привет'); eq(s('田中：こっちへ来い。'), '田中：こっちへ来い。'); eq(s('مرحبا يا صديقي'), 'مرحبا يا صديقي');
// parentheses only when shouted latin
eq(s('(OMINOUS MUSIC)'), ''); eq(s('he said (MUSIC) loudly'), 'he said (MUSIC) loudly'); eq(s('(ominous music)'), '(ominous music)'); eq(s('(He walks in slowly.)'), '(He walks in slowly.)'); eq(s('(музыка)'), '(музыка)'); eq(s('（ドアの音）'), '（ドアの音）');
// lyrics untouched; multi-line; empty
eq(s('♪ Hello darkness my old friend ♪'), '♪ Hello darkness my old friend ♪'); eq(s('♪ (music) ♪'), '♪ (music) ♪');
eq(s('[door creaks]\nHello there'), 'Hello there'); eq(s('[DOOR CREAKS]\n[WIND HOWLS]'), ''); eq(s('- JOHN: Hi.\n- MARY: Bye.'), '- Hi.\n- Bye.'); eq(s('[sighs]\nJOHN: Fine.\n(quietly) Go.'), 'Fine.\n(quietly) Go.');
eq(s('Meet me at [REDACTED].'), 'Meet me at .'); eq(s(''), ''); eq(s('   '), ''); eq(s('\n\n'), '');
// the drawn cue: italics kept on lines left whole, an emptied line dropped
eq(stripSdhCue('<i>[music]</i>\n<i>Hello there</i>'), '<i>Hello there</i>'); eq(stripSdhCue('<i>JOHN: Hi.</i>'), 'Hi.'); eq(stripSdhCue('<b>سلام</b>'), '<b>سلام</b>');
// gating: forced / foreign-only / non-Latin languages never filtered
ok('allowed: an English full track, an untagged one', sdhFilterAllowed({ lang: 'en' }) && sdhFilterAllowed({}) && sdhFilterAllowed(null));
ok('never: forced, foreign-only, Arabic, ara, Hebrew, Russian, Japanese, Chinese', ![{ forced: true, lang: 'en' }, { foreignOnly: true }, { lang: 'ar' }, { lang: 'ara' }, { lang: 'he' }, { lang: 'ru-RU' }, { lang: 'ja' }, { lang: 'zh_CN' }].some(sdhFilterAllowed));
ok('an SDH track told by its name', isSdhTrack({ name: 'Show.en.sdh.srt' }) && isSdhTrack({ title: 'English (SDH)' }) && isSdhTrack({ title: 'English CC' }) && !isSdhTrack({ title: 'English' }) && !isSdhTrack({ name: 'Chihiro.srt' }));
// the player: applied at draw time, off by default, mpv's safe filter only
const sub = fs.readFileSync(path.join(SRC, 'player/subtitles.ts'), 'utf8'); const prefs = fs.readFileSync(path.join(SRC, 'player/subPrefs.ts'), 'utf8'); const st = fs.readFileSync(path.join(SRC, 'player/assStyle.ts'), 'utf8');
ok('drawn: stripSdhCue in drawSubs, gated by sdhFilterAllowed', /hideSdh && sdhFilterAllowed\(/.test(sub) && /stripSdhCue\(x\.text\)/.test(sub));
ok('off by default', /hideSdh: false/.test(prefs));
ok('mpv: sub-filter-sdh (gated), sub-filter-sdh-harder never', /\['sub-filter-sdh', o\.sdh\]/.test(st) && /\['sub-filter-sdh-harder', false\]/.test(st) && /mpvSdhAllowed\(\)/.test(sub));
for (const l of ['en', 'ar', 'ja', 'ko', 'zh']) { const t = fs.readFileSync(path.join(SRC, `i18n/${l}.ts`), 'utf8'); ok(`${l}: the switch and the SDH mark named`, /\bsubHideSdh:/.test(t) && /\bsubHideSdhHint:/.test(t) && /\bsubMarkSdh:/.test(t)); }
console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
