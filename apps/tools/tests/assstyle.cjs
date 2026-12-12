// node tests/assstyle.cjs — A/C, a styled (ASS) subtitle takes the reader's style (src/player/assStyle.ts), as mpv's
// sub-ass-override: «own» (scale) — the dialogue styles resized and moved, the file's look kept; «override» (force,
// kinder) — the dialogue in the reader's colours, outline, box and size; signs, songs and typesetting (by name, or
// lines placed by hand) never touched; the controls lift the dialogue only with override on (C), never the signs;
// mpv gets the same as options (sub-scale, colours #AARRGGBB, sub-ass-override scale/force).
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); } };
const o = esb.buildSync({ entryPoints: [path.join(SRC, 'player/assStyle.ts')], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const m = { exports: {} }; new Function('module', 'exports', 'require', o.outputFiles[0].text)(m, m.exports, require); const A = m.exports;
const ASS = ['[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 1920', 'PlayResY: 1080', '', '[V4+ Styles]',
  'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
  'Style: Default,Arial,70,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,3,1,2,60,60,50,1',
  'Style: Top,Arial,70,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,3,1,8,60,60,50,1',
  'Style: Sign-Board,Times,50,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,0,0,2,10,10,10,1',
  'Style: OP Romaji,Arial,40,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,0,8,10,10,10,1',
  'Style: Placed,Arial,40,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,10,1',
  '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ...Array.from({ length: 20 }, (_, i) => `Dialogue: 0,0:00:${String(i).padStart(2, '0')}.00,0:00:${String(i).padStart(2, '0')}.90,Default,,0,0,0,,Line ${i}`),
  'Dialogue: 0,0:00:01.00,0:00:02.00,Top,,0,0,0,,Overlap',
  'Dialogue: 0,0:00:01.00,0:00:02.00,Sign-Board,,0,0,0,,{\\pos(400,300)}SHOP',
  ...Array.from({ length: 5 }, (_, i) => `Dialogue: 0,0:00:0${i}.00,0:00:0${i}.50,Placed,,0,0,0,,{\\pos(100,${100 + i})}x`),
  'Dialogue: 0,0:00:03.00,0:00:04.00,OP Romaji,,0,0,0,,{\\k20}la la'].join('\n');
const head = A.readAssHead(ASS);
ok('head: PlayResY, five styles, the lines counted (placed by hand counted)', head.playResY === 1080 && head.styles.length === 5 && head.use.Default.lines === 20 && head.use.Placed.placed === 5, head.use);
const kind = Object.fromEntries(head.styles.map((s) => [s.name, A.isDialogueStyle(s, head)]));
ok('dialogue: Default and Top; signs: Sign-Board (name), OP Romaji (name), Placed (its lines are \\pos)', kind.Default && kind.Top && !kind['Sign-Board'] && !kind['OP Romaji'] && !kind.Placed, kind);
ok('PlayResY: from X alone 3/4, none 288', A.readAssHead('[Script Info]\nPlayResX: 640\n').playResY === 480 && A.readAssHead('[Script Info]\n').playResY === 288);
const rs = { size: 150, pos: 90, color: '#ffd400', outline: '#101010', outlineWidth: 3, background: 'box', bgOpacity: 0.5, bold: true, italic: false, font: '' };
let p = A.stylePatches(head, rs, 'scale');
ok('scale: only the dialogue styles patched', Object.keys(p).sort().join() === 'Default,Top', Object.keys(p));
ok('scale: size ×1.5, bottom line raised by the position (10 % of 1080 = 108), no colours', p.Default.FontSize === 105 && p.Default.MarginV === 158 && p.Default.PrimaryColour === undefined && p.Default.BorderStyle === undefined, p.Default);
ok('scale: a top style is resized, not moved', p.Top.FontSize === 105 && p.Top.MarginV === undefined, p.Top);
ok('scale: the controls never move ASS (C: override only)', A.stylePatches(head, { ...rs, pos: 100 }, 'scale', 200, 540).Default.MarginV === undefined);
p = A.stylePatches(head, { ...rs, pos: 100 }, 'force');
ok('force: the reader\'s size (5.8 % × 1.5), colours as libass holds them (0xRRGGBBAA), bold, a half-opaque box', Math.abs(p.Default.FontSize - 94) < 0.1 && p.Default.PrimaryColour === 0xffd40000 && p.Default.OutlineColour === 0x10101000 && p.Default.Bold === -1 && p.Default.BorderStyle === 3 && p.Default.BackColour === 0x00000080, p.Default);
ok('force: signs untouched', !p['Sign-Board'] && !p['OP Romaji'] && !p.Placed);
p = A.stylePatches(head, { ...rs, pos: 100 }, 'force', 120, 540);
ok('C: controls showing (the lines must clear 120 px of a 540 px picture) → MarginV 240 in 1080 units; never below the file\'s', p.Default.MarginV === 240 && A.stylePatches(head, { ...rs, pos: 100 }, 'force', 5, 540).Default.MarginV === undefined, p.Default);
ok('C: a top style is never lifted', p.Top.MarginV === undefined);
ok('libassColour: white opaque, black 60 %', A.libassColour('#ffffff') === 0xffffff00 && A.libassColour('#000000', 0.6) === 0x66);
const mp = Object.fromEntries(A.mpvSubProps(rs, 'scale', { sdh: true }));
ok('mpv: sub-scale, #AARRGGBB colours, a box, scale → «scale»', mp['sub-scale'] === 1.5 && mp['sub-color'] === '#FFFFD400' && mp['sub-back-color'] === '#80000000' && mp['sub-ass-override'] === 'scale' && mp['sub-filter-sdh'] === true, mp);
ok('mpv (S10): the three ways as sub-ass-override — no, scale, force', ['no', 'scale', 'force'].every((m) => Object.fromEntries(A.mpvSubProps(rs, m, { sdh: false }))['sub-ass-override'] === m));
{ const n = Object.fromEntries(A.mpvSubProps(rs, 'no', { sdh: false, assScale: 9 })); ok('mpv (S10): a normalised scale → «scale» and sub-scale kept to 0.2–6', n['sub-ass-override'] === 'scale' && n['sub-scale'] === 6, n); }
{ const q = A.stylePatches(head, rs, 'no'); ok('no (S10): the file as it is — no style patched (only a missing font\'s face)', Object.keys(q).length === 0 && A.stylePatches(head, rs, 'no', 0, 0, { Default: 'Ar Face' }).Default?.FontName === 'Ar Face', q); }
console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
