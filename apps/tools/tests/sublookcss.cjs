// node tests/sublookcss.cjs: Harbor's subtitle look and track rules, pure (src/player/subLook.ts and what takes them):
// the outline ring (S18), a colour at an opacity, the text opacity and box colour reaching mpv, the styled renderer's
// dialogue and a burnt clip (S15), and «Never auto-select tracks containing» for subtitles and audio (S14).
const esbuild = require('esbuild'); const path = require('node:path');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); if (!c) fails++; };
const load = (f) => { const out = esbuild.buildSync({ entryPoints: [path.join(__dirname, '..', f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const m = {}; new Function('module', 'exports', out.outputFiles[0].text)(m, m.exports = {}); return m.exports; };
const L = load('src/player/subLook.ts'); const A = load('src/player/assStyle.ts'); const C = load('src/player/clipArgs.ts'); const P = load('src/player/subPick.ts');

// S18: the outline ring
const ring = L.outlineRing('#102030', 2).split(', ');
ok('outline 2 px: 12 hard shadows on the circle and inside it, none at the centre', ring.length === 12 && ring.includes('0px 2px 0 #102030') && ring.includes('-1px -1px 0 #102030') && !ring.some((x) => x.startsWith('0px 0px')), ring);
ok('outline in half-pixel steps (1.2 → 1, 2.5 a ring of half-pixel offsets)', L.outlineRing('#000', 1.2).split(', ').length === 4 && L.outlineRing('#000', 2.5).includes('-0.5px 2.5px 0 #000'));
ok('outline: nothing at 0; past 6 px no ring (the stroke is kept)', L.outlineRing('#000', 0) === '' && L.outlineRing('#000', 7) === '' && L.outlineRing('#000', 6).split(', ').length > 100);
ok('Harbor\'s shadow: three layers', L.SUB_SHADOW.split(/,(?![^(]*\))/).length === 3 && /0 0 18px/.test(L.SUB_SHADOW));
// S15: colours at an opacity
ok('a colour at an opacity as rgb(); not a colour → black', L.rgbA('#1A237E', 0.6) === 'rgb(26 35 126 / 0.6)' && L.rgbA('red', 2) === 'rgb(0 0 0 / 1)', [L.rgbA('#1A237E', 0.6), L.rgbA('red', 2)]);
ok('text opacity: 20–100 % as 0.2–1, unset opaque', L.textOpacity(70) === 0.7 && L.textOpacity(5) === 0.2 && L.textOpacity(undefined) === 1 && L.textOpacity(140) === 1);
const rs = { size: 100, pos: 100, color: '#ffffff', outline: '#000000', outlineWidth: 2, background: 'box', bgOpacity: 0.6, bold: false, italic: false, font: '' };
let mp = Object.fromEntries(A.mpvSubProps({ ...rs, opacity: 0.5, boxColor: '#1a237e' }, 'no', { sdh: false }));
ok('mpv: every colour\'s alpha times the text opacity, the box in its colour (0.6 × 0.5 → 4D)', mp['sub-color'] === '#80FFFFFF' && mp['sub-border-color'] === '#80000000' && mp['sub-back-color'] === '#4D1A237E', mp);
mp = Object.fromEntries(A.mpvSubProps(rs, 'no', { sdh: false }));
ok('mpv: left out, opaque and a black box as before', mp['sub-color'] === '#FFFFFFFF' && mp['sub-back-color'] === '#99000000', mp);
const head = A.readAssHead(['[Script Info]', 'PlayResY: 720', '[V4+ Styles]', 'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding', 'Style: Default,Arial,40,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,10,1', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text', 'Dialogue: 0,0:00:00.00,0:00:05.00,Default,,0,0,0,,Hi'].join('\n'));
const pt = A.stylePatches(head, { ...rs, opacity: 0.5, boxColor: '#1a237e' }, 'force').Default;
ok('styled dialogue («Use my style»): the text half opaque, the box in its colour', pt && (pt.PrimaryColour & 0xff) === 128 && pt.BackColour === ((0x1a237e << 8 | Math.round((1 - 0.3) * 255)) >>> 0), pt);
const look = C.plainLook({ font: 'Inter', size: 100, color: '#ffffff', outline: '#000000', outlineWidth: 2, bold: false, italic: false, pos: 100, background: 'box', bgOpacity: 0.6, opacity: 0.5, boxColor: '#1a237e' }, 720);
ok('a burnt clip: the text at its opacity, the box in its colour', look.primary === '&H80FFFFFF&' && look.outlineColour === '&HB37E231A&', look);
ok('a burnt clip\'s force_style carries the text\'s alpha', /PrimaryColour=&H80FFFFFF&/.test(C.forceStyle({ font: '', size: 100, color: '#ffffff', outline: '#000000', outlineWidth: 2, bold: false, italic: false, pos: 100, background: 'shadow', opacity: 0.5 }, 720)));
// S14: the block words
ok('block words: trimmed, lower case, once each; commas and Arabic commas', JSON.stringify(L.parseBlockWords(' Commentary, descriptive،commentary ,, ')) === '["commentary","descriptive"]');
const subs = [{ id: 'a', lang: 'en', title: 'English (Director Commentary)', default: true, cues: 10 }, { id: 'b', lang: 'en', title: 'English', cues: 10 }];
ok('subtitles: a word from the setting keeps its track from being chosen by itself', P.pickSubtitle(subs, ['en'], { block: L.blockWords(['commentary']) }).id === 'b');
ok('subtitles: the list emptied — the file\'s default again', P.pickSubtitle(subs, ['en'], { block: [] }).id === 'a');
ok('subtitles: a word of the reader\'s own (descriptive)', P.pickSubtitle([{ id: 'x', lang: 'en', title: 'Descriptive', default: true, cues: 3 }, { id: 'y', lang: 'en', cues: 3 }], ['en'], { block: ['descriptive'] }).id === 'y');
const au = [{ lang: 'ja', label: 'Japanese' }, { lang: 'en', label: 'English' }, { lang: 'en', label: 'Commentary' }, { lang: 'fr', label: 'Français' }];
ok('audio: a commentary chosen by itself → its language\'s other track', L.avoidBlockedAudio(au, 2, ['commentary'], ['ja']) === 1);
ok('audio: an allowed track is kept; no words, nothing done', L.avoidBlockedAudio(au, 0, ['commentary'], []) === -1 && L.avoidBlockedAudio(au, 2, [], []) === -1);
ok('audio: none of its language → the best of the reader\'s', L.avoidBlockedAudio([{ lang: 'de', label: 'Commentary' }, { lang: 'ja', label: 'JP' }, { lang: 'fr', label: 'FR' }], 0, ['commentary'], ['fr', 'ja']) === 2);
ok('audio: every track blocked → kept', L.avoidBlockedAudio([{ lang: 'en', label: 'Commentary 1' }, { lang: 'en', label: 'Commentary 2' }], 0, ['commentary'], []) === -1);
// S15: a saved look keeps the text opacity and box colour (Harbor's presets); one saved before them is opaque on black
const LK = load('src/player/subPresets.ts');
const pn = { subBackground: 'box', subFont: '', subSize: 90, subColor: '#FFFFFF', subOutline: '#000000', subOutlineWidth: 2, subPos: 100, subBgOpacity: 60, subOpacity: 70, subBoxColor: '#1A237E' };
const sv = LK.snapshot(pn, { align: 'center', assMode: 'no', spacing: 0 });
ok('look: opacity and box colour saved and given back', sv.opacity === 70 && sv.boxColor === '#1a237e' && LK.patchOf(sv).prefs.subOpacity === 70 && LK.patchOf(sv).prefs.subBoxColor === '#1a237e', sv);
const old = { id: 'o', name: 'Old', values: { ...sv } }; delete old.values.opacity; delete old.values.boxColor;
ok('look saved before them: matches only an opaque black box, and gives those back', !LK.matches(old, sv) && LK.matches(old, { ...sv, opacity: 100, boxColor: '#000000' }) && LK.patchOf(old.values).prefs.subOpacity === 100 && LK.patchOf(old.values).prefs.subBoxColor === '#000000');
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
