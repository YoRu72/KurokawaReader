// node tests/sublook.cjs: a burnt subtitle (clip, trim, GIF, the still a screenshot is made from) carries the viewer's
// whole subtitle style (src/player/clipArgs.ts plainLook, cuesToStyledAss, forceStyle, assInStyle, fontCell): the page's
// look for a loaded subtitle (its em at 5.8 % of the picture, sized by the font's own win box, the foot at 5 % + the
// lift, the box at its opacity, the stroke or glow, bold, the alignment, the second line on top or above),
// mpv's for the file's own track (sub-font-size 32 and sub-margin-y 12 of 720, sub-pos, sub-scale, sub-spacing), and a
// styled ASS as the ASS mode takes it. Pure; with ffmpeg here, one real libass render checks the size and the box.
const esbuild = require('esbuild'); const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const { spawnSync } = require('node:child_process');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); if (!c) fails++; };
const out = esbuild.buildSync({ entryPoints: [path.join(__dirname, '..', 'src/player/clipArgs.ts')], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' });
const m = {}; new Function('module', 'exports', out.outputFiles[0].text)(m, m.exports = {}); const C = m.exports;
const FONTS = path.join(__dirname, '..', 'src/assets/fonts');
const base = { font: 'Inter', size: 100, color: '#ffcc00', outline: '#102030', outlineWidth: 2, bold: false, italic: false, pos: 100, background: 'none' };
const near = (a, b, d = 0.15) => Math.abs(a - b) <= d;

// The font's proportions: libass sizes a face by its OS/2 win box, the page by its em.
const interCell = C.fontCell(new Uint8Array(fs.readFileSync(path.join(FONTS, 'Inter-Regular.ttf'))));
const uthCell = C.fontCell(new Uint8Array(fs.readFileSync(path.join(FONTS, 'UthmanTN1.ttf'))));
ok('fontCell: Inter 1.43, Uthman Taha Naskh 1.685; not a font → null', near(interCell, 1.43, 0.005) && near(uthCell, 1.685, 0.005) && C.fontCell(new Uint8Array(40)) === null, [interCell, uthCell]);

// The page's look.
let L = C.plainLook(base, 720);
ok('page: em 5.8 % of 720 in Inter units (59.7), not bold, foot at 5 % (36), 4 % from the sides, centred', L.size === 59.7 && L.bold === 0 && L.marginV === 36 && L.marginX === 51 && L.alignment === 2, L);
ok('page, no background: a stroke, 0.3 of the width outside (0.6 at 720), no shadow, BorderStyle 1', L.borderStyle === 1 && L.outline === 0.6 && L.shadow === 0 && L.outlineColour === '&H00302010&', L);
L = C.plainLook({ ...base, pos: 80, size: 150, bold: true, align: 'left', cell: uthCell }, 1080, 1920);
ok('page: size 150 % in Uthman units, bold, the lift (pos 80 → 25 % of 1080), left', L.size === Math.round(1080 * 0.058 * 1.5 * uthCell * 10) / 10 && L.bold === -1 && L.marginV === 270 && L.alignment === 1 && L.marginX === 77, L);
L = C.plainLook({ ...base, background: 'box', bgOpacity: 0.3 }, 1080);
ok('page, box: BorderStyle 3, the box black at the chosen opacity (30 % → alpha B3)', L.borderStyle === 3 && L.outlineColour === '&HB3000000&' && L.shadow === 0 && L.outline === 6, L);
L = C.plainLook({ ...base, background: 'shadow', outlineWidth: 4 }, 720);
ok('page, shadow: a glow (outline + blur of the width) and a 2 px drop shadow', L.borderStyle === 1 && L.outline === 2 && L.blur === 2 && L.shadow === 2, L);
// On screen: the picture 300 px tall, the em clamped to 15 px — and that scaled to a 1080-line frame.
L = C.plainLook({ ...base, size: 50, viewH: 300 }, 1080);
ok('page: the screen\'s 15 px floor kept (300 px picture → 54 video px em), the stroke by the same scale', L.size === Math.round(15 * 3.6 * 1.43 * 10) / 10 && L.outline === Math.round(2 * 3.6 * 0.3 * 10) / 10, L);

// mpv's look (the file's own track).
L = C.plainLook({ ...base, by: 'mpv', size: 150, background: 'shadow', align: 'right', spacing: 2 }, 1080);
ok('mpv: 32 of 720 × sub-scale (72 at 1080, 150 %), bold -1/0, sub-shadow-offset 1.4, right, sub-spacing', L.size === 72 && L.bold === 0 && L.shadow === 2.1 && L.outline === 3 && L.alignment === 3 && L.spacing === 3, L);
ok('mpv: sub-pos 100 → the margin 12 of 720 (18), sub-pos 50 → halfway up', L.marginV === 18 && C.plainLook({ ...base, by: 'mpv', pos: 50 }, 1080).marginV === 549, L.marginV);
ok('mpv, box: BorderStyle 3 in the back colour at its opacity', C.plainLook({ ...base, by: 'mpv', background: 'box', bgOpacity: 1 }, 720).outlineColour === '&H00000000&');

// The ASS made of plain lines, with the second line.
const cues = [{ start: 1, end: 2, text: 'Main' }, { start: 3, end: 4, text: 'Sign', top: true }];
let ass = C.cuesToStyledAss(cues, { ...base, align: 'right' }, 720, { w0: 960 });
ok('ASS: PlayRes the picture\'s (960×720); the Top style at the top row, right, 5 % down; a top cue in it', /PlayResX: 960/.test(ass) && /Style: Top,Inter,59.7,&H0000CCFF&,&H000000FF&,&H00302010&,&H33000000&,0,0,0,0,100,100,0,0,1,0.6,0,9,38,38,36,-1/.test(ass) && ass.includes(',Top,,0,0,0,,Sign'), ass);
ass = C.cuesToStyledAss(cues, base, 720, { second: { cues: [{ start: 1, end: 2, text: 'Second' }], place: 'above', scale: 0.5 } });
const iMain = ass.indexOf(',Default,,0,0,0,,Main'), iSec = ass.indexOf(',Second,,0,0,0,,Second');
ok('second «above»: half size, the main line\'s place, written after the main lines (libass stacks it above); a top cue joins the main box', /Style: Second,Inter,29.9,.*,2,51,51,36,-1/.test(ass) && iMain > 0 && iSec > iMain && ass.includes(',Default,,0,0,0,,Sign'), ass);
ass = C.cuesToStyledAss(cues, base, 720, { second: { cues: [{ start: 1, end: 2, text: 'Second' }], place: 'top', scale: 1 } });
ok('second «top»: the top row, 5 % down', /Style: Second,Inter,59.7,.*,8,51,51,36,-1/.test(ass), ass);
ass = C.cuesToStyledAss(cues, base, 720, { second: { cues: [{ start: 1, end: 2, text: 'Second' }], place: 'pos', pos: 40, scale: 1 } });
ok('second at its own place (40): the top row, its top edge 40 % down (288 of 720), not at the top', /Style: Second,Inter,59.7,.*,8,51,51,288,-1/.test(ass), ass.split('\n').filter((l) => l.startsWith('Style: Second')));
ok('second at its own place past the bottom (150): kept on the picture (95 %)', /Style: Second,[^\n]*,8,51,51,684,-1/.test(C.cuesToStyledAss(cues, base, 720, { second: { cues: [{ start: 1, end: 2, text: 'S' }], place: 'pos', pos: 150, scale: 1 } })));
ok('second: drawn at .92 of the line\'s opacity, as the page\'s .kt-cue2 (alpha 14)', /Style: Second,Inter,59.7,&H1400CCFF&/.test(ass), ass.split('\n').filter((l) => l.startsWith('Style: Second')));
L = C.plainLook({ ...base, colorAlpha: 0.5, outlineAlpha: 0.25 }, 720);
ok('the text colour\'s and the outline colour\'s own opacity: 50 % → alpha 80, 25 % → BF', L.primary === '&H8000CCFF&' && L.outlineColour === '&HBF302010&', L);
L = C.plainLook({ ...base, colorAlpha: 0.5, opacity: 0.5 }, 720);
ok('the whole line\'s opacity times the colour\'s: 50 % × 50 % → alpha BF', L.primary === '&HBF00CCFF&', L);
L = C.plainLook({ ...base, background: 'box', boxColor: '#204060', bgOpacity: 1, opacity: 0.5 }, 720);
ok('the box in its own colour at the box and line opacity (#204060, 100 % × 50 % → &H80604020&)', L.outlineColour === '&H80604020&', L);
const fo2 = C.assInStyle('[Script Info]\nScriptType: v4.00+\nPlayResY: 720\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial,40,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,10,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,Hi\n', { ...base, assMode: 'force', colorAlpha: 0.5 });
ok('a styled track in the viewer\'s look takes the text colour\'s opacity too', /^Style: Default,[^,]*,[^,]*,&H80/m.test(fo2), fo2.split('\n').filter((l) => l.startsWith('Style')));
ok('forceStyle: the same look as libass options', /FontSize=59.7,.*BorderStyle=1,Bold=0,.*Alignment=2,MarginL=51,MarginR=51,MarginV=36/.test(C.forceStyle(base, 720)), C.forceStyle(base, 720));

// A styled ASS as the mode takes it.
const ASS = ['[Script Info]', 'PlayResX: 1920', 'PlayResY: 1080', '', '[V4+ Styles]',
  'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
  'Style: Default,Arial,70,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,3,1,2,60,60,50,1',
  'Style: Sign-Board,Times,50,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,0,0,2,10,10,10,1',
  '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ...Array.from({ length: 8 }, (_, i) => `Dialogue: 0,0:00:0${i}.00,0:00:0${i}.90,Default,,0,0,0,,Line ${i}`), 'Dialogue: 0,0:00:01.00,0:00:02.00,Sign-Board,,0,0,0,,{\\pos(400,300)}SHOP'].join('\n');
ok('ASS mode «no» (or none given): the file as it is', C.assInStyle(ASS, { ...base, assMode: 'no' }) === ASS && C.assInStyle(ASS, base) === ASS);
const sc = C.assInStyle(ASS, { ...base, size: 150, pos: 90, assMode: 'scale' });
ok('«scale»: the dialogue resized (70 → 105) and raised by the position, its look kept; the sign untouched', sc.includes('Style: Default,Arial,105,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,3,1,2,60,60,158,1') && sc.includes('Style: Sign-Board,Times,50,'), sc.split('\n').filter((l) => l.startsWith('Style')));
const fo = C.assInStyle(ASS, { ...base, bold: true, background: 'box', bgOpacity: 0.5, align: 'left', assMode: 'force' });
ok('«force»: the dialogue in the viewer\'s size, colours, box at its opacity, bold and alignment; the sign untouched', /^Style: Default,Arial,62.6,&H0000CCFF,&H000000FF,&H00302010,&H80000000,-1,0,0,0,100,100,0,0,3,\d+(\.\d+)?,0,1,60,60,50,1$/m.test(fo) && fo.includes('Style: Sign-Board,Times,50,&H00FFFFFF,'), fo.split('\n').filter((l) => l.startsWith('Style')));

// A real libass draw (ffmpeg's ass filter), when ffmpeg is here: the page's 41.8 px em in Inter comes out as Inter's
// cap height (0.727 em ≈ 30 px) on a 720-line frame, and the box is drawn in its black at the chosen opacity.
const ff = spawnSync('ffmpeg', ['-hide_banner', '-filters'], { encoding: 'utf8' });
if (ff.status !== 0 || !/\bass\b/.test(ff.stdout)) console.log('skip libass render (no ffmpeg with the ass filter here)');
else {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sublook-')); fs.mkdirSync(path.join(dir, 'fonts')); fs.copyFileSync(path.join(FONTS, 'Inter-Regular.ttf'), path.join(dir, 'fonts', 'Inter-Regular.ttf'));
  const render = (st, text) => {
    fs.writeFileSync(path.join(dir, 'a.ass'), C.cuesToStyledAss([{ start: 0, end: 5, text }], st, 720, { w0: 1280 }));
    const r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x808080:s=1280x720:d=1', '-vf', 'ass=a.ass:fontsdir=fonts', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { cwd: dir, maxBuffer: 1 << 24 });
    return r.status === 0 ? r.stdout : null;
  };
  const rows = (px, pred) => { const ys = []; for (let y = 0; y < 720; y++) for (let x = 0; x < 1280; x++) { const i = (y * 1280 + x) * 3; if (pred(px[i], px[i + 1], px[i + 2])) { ys.push(y); break; } } return ys.length ? [ys[0], ys[ys.length - 1]] : null; };
  const a = render({ ...base, color: '#ffffff', outlineWidth: 0 }, 'HHHH');
  const caps = a && rows(a, (r, g, b) => r > 200 && g > 200 && b > 200);
  ok('libass: Inter\'s cap height at the page\'s em (≈ 30 px of 720), its baseline a descent above the 5 % foot (as the page\'s line box)', !!caps && near(caps[1] - caps[0] + 1, 0.727 * 41.76, 2) && near(720 - 1 - caps[1], 36 + 41.76 * 0.29, 3), caps);
  const b = render({ ...base, color: '#ffffff', background: 'box', bgOpacity: 1 }, 'HHHH');
  const boxY = b && rows(b, (r, g, bl) => r < 10 && g < 10 && bl < 10);
  const c = render({ ...base, color: '#ffffff', background: 'box', bgOpacity: 0.5 }, 'HHHH');
  const halfY = c && rows(c, (r, g, bl) => r > 50 && r < 90 && Math.abs(r - g) < 4 && Math.abs(g - bl) < 4);
  ok('libass: the box drawn black (opaque), and half-grey at 50 %', !!boxY && !!halfY, { boxY, halfY });
  fs.rmSync(dir, { recursive: true, force: true });
}
if (fails) { console.log(`${fails} failed`); process.exit(1); } console.log('all passed');
