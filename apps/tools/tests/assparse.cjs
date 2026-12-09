// node tests/assparse.cjs — the page's own ASS reading (src/player/subs.ts parseCues, fonts.ts fontsUsed, subsync.ts
// scaleAssTimes, capture/clipPlan.ts assDefaultFont) on a made-up fansub-shaped file: a UTF-8 BOM, an embedded
// [Fonts] section whose uuencoded lines start with «[» (one even reads «[...]»), vector drawings (\p1 … \p0) beside
// Arabic signs, \pos/\move/\clip/\t. Drawings are shapes, never cue text (the cue list, plain fallback, SRT export,
// line seek); the font lines are not sections or events.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); } };
const o = esb.buildSync({ stdin: { contents: `export * from './player/subs'; export { fontsUsed } from './player/fonts'; export { scaleAssTimes } from './player/subsync'; export { assDefaultFont } from './capture/clipPlan';`, resolveDir: SRC, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.woff2': 'file', '.ttf': 'file' }, outdir: 'x' });
const m = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports, require); const S = m.exports;

const ASS = '﻿' + ['[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 1920', 'PlayResY: 1080', '', '[V4+ Styles]',
  'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
  'Style: Default,KFGQPC Uthman Taha Naskh,90,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,3.9,0,2,150,150,33,178',
  'Style: Signs,SA Hazm Swash,49,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,5,0,0,0,178',
  'Style: Fx,Arial,20,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1', '',
  '[Fonts]', 'fontname: sa-hazm-swash-regular_0.ttf', 'M````0`0`@``8`!``$!/4R\\R``!^```````!@!4&]S=`.`#@``',
  '[$DI=?]^X\\X@\\?#ZY7HB@?*&YL8D)?0"Z%8EF?66Z7HG*?<BZZ8I3', '[Events]X', '[ABC]', 'Dialogue:X', '',
  '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  'Dialogue: 0,0:00:01.00,0:00:04.00,Default,,0,0,0,,أهلاً بك\\Nفي الحلقة',
  'Dialogue: 0,0:00:02.00,0:00:03.00,Fx,,0,0,0,,{\\an7\\pos(100,200)\\p1\\bord0}m 10 -78 l 26 -78 -10 78 -26 78{\\p0}',
  'Dialogue: 0,0:00:02.00,0:00:03.00,Fx,,0,0,0,,{\\p2\\clip(0,0,10,10)}m 0 0 b 10 0 10 10 0 10',
  'Dialogue: 0,0:00:02.00,0:00:03.00,Signs,,0,0,0,,{\\move(1714,985,1674,985)\\t(\\blur0.8)\\clip(1877,0,1920,1080)}تَخِبُّ{\\p1}m 0 0 l 5 5{\\p0} الخُطى',
  'Dialogue: 0,0:00:05.00,0:00:06.00,Signs,,0,0,0,,{\\pos(960,100)\\fnTabshoor Demo\\pbo4}لافتة',
  '', '[Aegisub Extradata]', 'Data: 1,x,y'].join('\r\n');

const text = S.decodeSubtitle(new TextEncoder().encode(ASS));
ok('the BOM is not part of the text', text.charCodeAt(0) !== 0xfeff && text.startsWith('[Script Info]'));
ok('read as ASS', S.sniffFormat('x.ass', text) === 'ass');
const cues = S.parseCues(text, 'ass');
ok('three cues: the drawing-only lines dropped', cues.length === 3, cues);
ok('no drawing commands in any cue', !cues.some((c) => /\bm\s+-?\d+\s+-?\d+|\bl\s+\d+\s+\d+/.test(c.text)), cues.map((c) => c.text));
ok('a sign with a drawing inside keeps its words on both sides', cues.some((c) => c.text === 'تَخِبُّ الخُطى'), cues.map((c) => c.text));
ok('\\pos and \\pbo are not drawing switches', cues.some((c) => c.text === 'لافتة'));
ok('the dialogue line with its line break', cues[0].text === 'أهلاً بك\nفي الحلقة' && cues[0].start === 1 && cues[0].end === 4, cues[0]);
ok('the uuencoded «Dialogue:X» font line is not an event', !cues.some((c) => /X/.test(c.text)));
ok('fontsUsed: the styles and \\fn, nothing from the [Fonts] lines', JSON.stringify(S.fontsUsed(text).sort()) === JSON.stringify(['Arial', 'KFGQPC Uthman Taha Naskh', 'SA Hazm Swash', 'Tabshoor Demo']), S.fontsUsed(text));
const scaled = S.scaleAssTimes(text, 2);
ok('scaleAssTimes: every Dialogue retimed, the [Fonts] lines untouched', /Dialogue: 0,0:00:02\.00,0:00:08\.00,Default/.test(scaled) && scaled.includes('[$DI=?]^X\\X@\\?#ZY7HB@?*&YL8D)?0"Z%8EF?66Z7HG*?<BZZ8I3') && scaled.includes('[ABC]'), scaled.split('\r\n').filter((l) => /^Dialogue/.test(l)).slice(0, 2));
const d = S.assDefaultFont(text, ['arial']);
ok('assDefaultFont (clip burn plan): styles still read after the [Fonts] lines, the section kept', d.changed.includes('SA Hazm Swash') && d.ass.includes('fontname: sa-hazm-swash-regular_0.ttf') && d.ass.includes('[ABC]'), d.changed);
const shifted = S.shiftAss(text, 1);
ok('shiftAss: the events moved, the font lines kept byte for byte', /Dialogue: 0,0:00:02\.00,0:00:05\.00,Default/.test(shifted) && shifted.includes('[$DI=?]^X\\X@'));
console.log(`${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
