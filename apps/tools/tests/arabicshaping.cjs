// node tests/arabicshaping.cjs: the Arabic fallback font (src/assets/fonts/UthmanTN1.woff2, the app's Uthman Taha
// Naskh) drawn by libass the way burned-in subtitles and stills draw it — this machine's ffmpeg, `ass=…:shaping=complex`,
// the WOFF2 in the fonts folder — compared word by word with the page's own drawing of the same word in the same font
// (a canvas, the font loaded from the same file). Made-up words: every Arabic letter isolated, initial, medial and
// final (a letter that joins on one side only: isolated and final), the lam-alef ligatures with and without hamza and
// madda, and the common marks (fatha, damma, kasra, sukun, shadda, shadda with a vowel, the three tanwin). For each
// word: libass drew ink (no letter vanished), and its ink box and shape match the page's within a tolerance. A
// control proves the comparison can see a wrong form: the same letters kept apart (a zero-width non-joiner between
// them, so every one is isolated) must NOT match the joined word. KT_REQUIRE_FFMPEG=1 makes ffmpeg (with libass)
// required.
const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const http = require('node:http'); const { execFileSync } = require('node:child_process');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); } };
let ff = true; try { ff = execFileSync('ffmpeg', ['-hide_banner', '-filters'], { encoding: 'utf8' }).includes(' ass '); } catch { ff = false; }
if (!ff) { if (process.env.KT_REQUIRE_FFMPEG) { console.log('FAIL ffmpeg with libass is required here'); process.exit(1); } console.log('ffmpeg with libass not available - arabicshaping skipped'); process.exit(0); }

const FONT = path.join(__dirname, '..', 'src/assets/fonts/UthmanTN1.woff2'); const FAMILY = 'KFGQPC Uthman Taha Naskh';
const DUAL = 'بتثجحخسشصضطظعغفقكلمنهيئ'.split(''); const RIGHT = 'اأإآدذرزوؤة'.split(''); const B = 'ب';
const words = [];
for (const L of DUAL) words.push([`${L} isolated`, L], [`${L} initial`, L + B], [`${L} medial`, B + L + B], [`${L} final`, B + L]);
for (const L of RIGHT) words.push([`${L} isolated`, L], [`${L} final`, B + L]);
words.push(['ء', 'ء'], ['ى final', B + 'ى'], ['لا', 'لا'], ['لأ', 'لأ'], ['لإ', 'لإ'], ['لآ', 'لآ'], ['بلا', 'بلا'], ['هذه', 'هذه'], ['وجهه', 'وجهه'], ['الله', 'الله']);
for (const [n, mk] of [['fatha', 'َ'], ['damma', 'ُ'], ['kasra', 'ِ'], ['sukun', 'ْ'], ['shadda', 'ّ'], ['shadda+fatha', 'َّ'], ['shadda+kasra', 'ِّ'], ['tanwin fath', 'ً'], ['tanwin damm', 'ٌ'], ['tanwin kasr', 'ٍ']]) words.push([`mark ${n}`, `ك${mk}ت${mk}ب${mk}`]);
// (The control: joined words against the same letters kept apart.)
const ZW = '\u200c'; const controls = [['هذه', 'هذه'], ['بيت', 'بيت'], ['يعلم', 'يعلم'], ['مستقبل', 'مستقبل']].map(([n, w]) => [n, w, w.split('').join(ZW)]);

const COLS = 8, CW = 260, CH = 180, SIZE = 90; const all = [...words.map((w) => w[1]), ...controls.map((c) => c[1]), ...controls.map((c) => c[2])];
const ROWS = Math.ceil(all.length / COLS); const W = COLS * CW, H = ROWS * CH;
const cell = (i) => [(i % COLS) * CW, Math.floor(i / COLS) * CH];
const D = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-arshape-')); const fd = path.join(D, 'fonts'); fs.mkdirSync(fd); fs.copyFileSync(path.join(__dirname, '..', 'src/assets/fonts/UthmanTN1.ttf'), path.join(fd, 'KT-Uthman.ttf'));
const ass = ['[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, 'WrapStyle: 2', 'ScaledBorderAndShadow: yes', '', '[V4+ Styles]',
  'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
  `Style: W,${FAMILY},${SIZE},&H00000000,&H000000FF,&H00FFFFFF,&H00FFFFFF,0,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1`, '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ...all.map((w, i) => { const [x, y] = cell(i); return `Dialogue: 0,0:00:00.00,0:00:05.00,W,,0,0,0,,{\\an5\\pos(${x + CW / 2},${y + CH / 2})}${w}`; })].join('\n');
fs.writeFileSync(path.join(D, 'w.ass'), ass);
const png = path.join(D, 'libass.png');
const esc = (p) => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=white:s=${W}x${H}:d=1`, '-vf', `ass='${esc(path.join(D, 'w.ass'))}':fontsdir='${esc(fd)}':shaping=complex`, '-frames:v', '1', png]);

const web = http.createServer((req, res) => {
  if (req.url === '/font.woff2') { res.writeHead(200, { 'content-type': 'font/woff2' }); return res.end(fs.readFileSync(FONT)); }
  if (req.url === '/libass.png') { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(fs.readFileSync(png)); }
  res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><meta charset="utf-8"><body></body>');
}).listen(0, '127.0.0.1', async () => {
  const { chromium } = require('playwright'); const br = await chromium.launch(); const p = await br.newPage();
  try {
    await p.goto(`http://127.0.0.1:${web.address().port}/`);
    const res = await p.evaluate(async ([all, COLS, CW, CH, SIZE, W, H, NW]) => {
      const f = new FontFace('KT Uthman', 'url(/font.woff2)'); await f.load(); document.fonts.add(f);
      const img = new Image(); img.src = '/libass.png'; await img.decode();
      const a = document.createElement('canvas'); a.width = W; a.height = H; const ga = a.getContext('2d', { willReadFrequently: true }); ga.drawImage(img, 0, 0);
      const b = document.createElement('canvas'); b.width = W; b.height = H; const gb = b.getContext('2d', { willReadFrequently: true });
      // (libass sizes a font by its line height, the page by its em: the page's size is matched to libass's first, from
      // the median width ratio over the words, then the words drawn again at that size.)
      const draw = (px) => { gb.fillStyle = '#fff'; gb.fillRect(0, 0, W, H); gb.fillStyle = '#000'; gb.font = `${px}px 'KT Uthman'`; gb.textAlign = 'center'; gb.textBaseline = 'middle'; gb.direction = 'rtl';
        all.forEach((w, i) => gb.fillText(w, (i % COLS) * CW + CW / 2, Math.floor(i / COLS) * CH + CH / 2)); };
      // One cell's ink: its box and a 24×16 mask of the box (so the comparison does not care where in the cell it sits).
      const ink = (g, i) => {
        const x0 = (i % COLS) * CW, y0 = Math.floor(i / COLS) * CH; const d = g.getImageData(x0, y0, CW, CH).data; let l = CW, r = -1, t = CH, bt = -1; const on = [];
        for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) { const v = d[(y * CW + x) * 4] < 128; on.push(v); if (v) { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); bt = Math.max(bt, y); } }
        if (r < 0) return { empty: true };
        const MW = 24, MH = 16; const m = new Array(MW * MH).fill(0); const bw = r - l + 1, bh = bt - t + 1;
        for (let y = t; y <= bt; y++) for (let x = l; x <= r; x++) if (on[y * CW + x]) m[Math.min(MH - 1, Math.floor(((y - t) * MH) / bh)) * MW + Math.min(MW - 1, Math.floor(((x - l) * MW) / bw))] = 1;
        return { w: bw, h: bh, m };
      };
      draw(SIZE); const ratios = []; for (let i = 0; i < NW; i++) { const A = ink(ga, i), Bk = ink(gb, i); if (!A.empty && !Bk.empty && Bk.w > 20) ratios.push(A.w / Bk.w); }
      ratios.sort((x, y) => x - y); const k = ratios[Math.floor(ratios.length / 2)] || 1; draw(SIZE * k);
      return all.map((_, i) => { const A = ink(ga, i), Bk = ink(gb, i); if (A.empty || Bk.empty) return { emptyA: !!A.empty, emptyB: !!Bk.empty };
        // (Agreement with one cell of slack: a cell inked on one side counts as matched when the other has ink in its
        // 3×3 neighbourhood — two rasterisers put a thin stroke a sub-pixel apart.)
        const near = (m, k) => { const x = k % 24, y = Math.floor(k / 24); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && xx < 24 && yy >= 0 && yy < 16 && m[yy * 24 + xx]) return 1; } return 0; };
        let inter = 0, uni = 0; for (let k = 0; k < A.m.length; k++) { if (!A.m[k] && !Bk.m[k]) continue; uni++; if ((A.m[k] && near(Bk.m, k)) || (Bk.m[k] && near(A.m, k))) inter++; }
        return { wa: A.w, wb: Bk.w, ha: A.h, hb: Bk.h, iou: inter / Math.max(1, uni) }; });
    }, [all, COLS, CW, CH, SIZE, W, H, words.length]);
    const same = (r) => !r.emptyA && !r.emptyB && Math.abs(r.wa - r.wb) <= Math.max(4, r.wb * 0.08) && Math.abs(r.ha - r.hb) <= Math.max(4, r.hb * 0.1) && r.iou >= 0.85;
    words.forEach(([name], i) => { const r = res[i]; ok(`libass drew «${name}» (${words[i][1]})`, !r.emptyA, r); ok(`«${name}»: libass and the page agree (box and shape)`, same(r), r); });
    // The control: the joined word as libass drew it against the page's word with its letters kept apart.
    const n0 = words.length; const joined = controls.map((_, k) => n0 + k);
    for (let k = 0; k < controls.length; k++) {
      // (Isolated forms are wider and shaped otherwise: the box test above must tell them from the joined word.)
      const apart = res[n0 + controls.length + k]; const j = res[joined[k]];
      ok(`control «${controls[k][0]}»: the joined word agrees`, same(j), j);
      ok(`control «${controls[k][0]}»: its letters kept apart are told from the joined word`, !apart.emptyA && !(Math.abs(apart.wa - j.wa) <= Math.max(4, j.wa * 0.08) && Math.abs(apart.ha - j.ha) <= Math.max(4, j.ha * 0.1)), { apart, joined: j });
    }
    const ious = res.slice(0, n0).map((r) => r.iou || 0).sort((a, b) => a - b);
    console.log(`words: ${n0}, shape agreement (IoU) lowest ${ious[0].toFixed(2)}, median ${ious[Math.floor(n0 / 2)].toFixed(2)}`);
    if (process.env.CAP_SHOTS) fs.copyFileSync(png, path.join(process.env.CAP_SHOTS, 'GIF1-arabic-libass.png'));
  } catch (e) { ok('ran to its end', false, String(e && e.stack || e)); }
  await br.close(); web.close(); fs.rmSync(D, { recursive: true, force: true });
  console.log(fails ? `arabicshaping: ${fails} FAILED, ${passes} passed` : `arabicshaping: all ${passes} passed`); process.exit(fails ? 1 : 0);
});
