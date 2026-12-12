// Pixel proof for mpvwin.mjs's font phase: the subtitle mpv drew, compared with references libass draws here (ffmpeg's
// subtitles filter) from the very same font files and subtitle. Each picture is a pair — the paused frame with and
// without the subtitle — so the line's ink (fill, outline, shadow) is what differs, whatever the picture under it. A
// line is described by its ink's box (width / height) and its ink profiles across and down the box, all relative to
// the box, so the sizes the two renderers use need not match.
//   node tests/drive/fontpix.mjs --self-test   (Linux: two fonts told apart across sizes, outlines and renderers' sizes)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const FF = (() => { for (const c of ['ffmpeg', 'C:\\ProgramData\\chocolatey\\bin\\ffmpeg.exe']) { try { execFileSync(c, ['-version'], { stdio: 'ignore' }); return c; } catch { /* next */ } } return 'ffmpeg'; })();
const ff = (args, cwd) => execFileSync(FF, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { cwd, maxBuffer: 1 << 28 });

/** A picture (PNG) or a video's frame at `t` s as raw RGB, w × h. */
export function raw(src, w, h, { t = null, vf = null, cwd } = {}) {
  const b = ff([...(t !== null ? ['-ss', String(t)] : []), '-i', src, ...(vf ? ['-vf', `${vf},scale=${w}:${h}`] : ['-vf', `scale=${w}:${h}`]), '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], cwd);
  if (b.length !== w * h * 3) throw new Error(`raw ${src}: ${b.length} bytes, not ${w}x${h}`); return b;
}
/** Where two pictures differ (the subtitle's ink), in the lower `band` of the picture: 1 per pixel. */
export function ink(a, b, w, h, band = 0.45, thr = 48) {
  const m = new Uint8Array(w * h); const y0 = Math.floor(h * (1 - band));
  for (let y = y0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 3; if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > thr) m[y * w + x] = 1; }
  return m;
}
const resample = (v, n) => { const o = new Array(n).fill(0); for (let i = 0; i < n; i++) { const a = Math.floor(i * v.length / n), z = Math.max(a + 1, Math.floor((i + 1) * v.length / n)); let s = 0; for (let k = a; k < z; k++) s += v[k]; o[i] = s / (z - a); } return o; };
/** The ink's box and its profiles: across (how much of each column, 96 bins) and down (24 bins), each 0..1. */
export function signature(m, w, h) {
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  // (Specks — a pixel or two the encoders differ by — left out: a column or row counts with at least 2 ink pixels.)
  const col = new Array(w).fill(0), row = new Array(h).fill(0); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m[y * w + x]) { col[x]++; row[y]++; }
  for (let x = 0; x < w; x++) if (col[x] >= 2) { x0 = Math.min(x0, x); x1 = x; }
  for (let y = 0; y < h; y++) if (row[y] >= 2) { y0 = Math.min(y0, y); y1 = y; }
  if (x1 < 0 || y1 < 0) return null;
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1; const c = [], r = [];
  for (let x = x0; x <= x1; x++) { let s = 0; for (let y = y0; y <= y1; y++) s += m[y * w + x]; c.push(s / bh); }
  for (let y = y0; y <= y1; y++) { let s = 0; for (let x = x0; x <= x1; x++) s += m[y * w + x]; r.push(s / bw); }
  return { box: { x: x0, y: y0, w: bw, h: bh }, ar: bw / bh, col: resample(c, 96), row: resample(r, 24) };
}
/** How far two lines are apart: the box's shape (|log of the width/height ratios|) plus the profiles' mean differences. */
export function distance(a, b) {
  const md = (p, q) => p.reduce((s, v, i) => s + Math.abs(v - q[i]), 0) / p.length;
  const arD = Math.abs(Math.log(a.ar / b.ar)); return { ar: arD, col: md(a.col, b.col), row: md(a.row, b.row), d: arD + md(a.col, b.col) + md(a.row, b.row) };
}
/** The verdict: close to its own reference (box ratio within `arTol`, distance under `dMax`) and clearly apart from the
 *  other font's (its distance at least `apart` times the own one's, and over `dMin`). */
export function verdict(own, other, { arTol = 0.07, dMax = 0.2, apart = 2, dMin = 0.12 } = {}) {
  const close = own.ar <= arTol && own.d <= dMax; const away = other.d >= Math.max(apart * own.d, dMin);
  return { ok: close && away, close, away };
}
/** A cut of a picture (PNG out), for the eyes. */
export function crop(src, box, out, pad = 12) { ff(['-i', src, '-vf', `crop=${box.w + 2 * pad}:${box.h + 2 * pad}:${Math.max(0, box.x - pad)}:${Math.max(0, box.y - pad)}`, '-frames:v', '1', out]); }

/** libass's drawing of a subtitle (ffmpeg's subtitles filter) on the video's frame at `t`, with fonts only from `fontsDir`
 *  (and the subtitle's own [Fonts] / the .mkv's attachments): in `work`, the subtitle as sub.<ext>, the fonts as fonts/.
 *  `style`: an ASS style override (force_style). Returns [with, without] as raw RGB and the PNG of «with». */
export function reference({ video, sub, t, w, h, fontsDir, style = '', work, extraFonts = [] }) {
  fs.rmSync(work, { recursive: true, force: true }); fs.mkdirSync(path.join(work, 'fonts'), { recursive: true });
  for (const f of fs.readdirSync(fontsDir)) fs.copyFileSync(path.join(fontsDir, f), path.join(work, 'fonts', f));
  for (const f of extraFonts) fs.copyFileSync(f, path.join(work, 'fonts', path.basename(f)));
  const name = 'sub' + path.extname(sub); fs.copyFileSync(sub, path.join(work, name));
  const vf = `subtitles=filename=${name}:fontsdir=fonts${style ? `:force_style='${style}'` : ''}`;
  const png = path.join(work, 'ref.png'); ff(['-ss', String(t), '-i', video, '-vf', `${vf},scale=${w}:${h}`, '-frames:v', '1', png], work);
  return { with: raw(png, w, h), without: raw(video, w, h, { t }), png };
}

// ---- the self-test: libass draws one line in two fonts, at two sizes; each told from the other, matched to itself
async function selfTest() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fontpix-')); let bad = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + '  ' + JSON.stringify(x)); if (!c) bad++; };
  const here = path.dirname(fileURLToPath(import.meta.url)); const { renameFont, assText } = await import('./mkfonts.mjs');
  const pick = (re) => { const f = execFileSync('sh', ['-c', `fc-list --format '%{file}\\n' | grep -iE '${re}' | grep -i '\\.ttf$' | head -1`]).toString().trim(); if (!f) throw new Error('no font ' + re); return f; };
  const fonts = path.join(tmp, 'fonts'); fs.mkdirSync(fonts);
  fs.writeFileSync(path.join(fonts, 'a.ttf'), renameFont(fs.readFileSync(pick('LiberationMono-Regular')), 'KT Drive Test'));
  fs.writeFileSync(path.join(fonts, 'b.ttf'), renameFont(fs.readFileSync(pick('LiberationSerif-Regular')), 'KT Folder Face'));
  fs.writeFileSync(path.join(fonts, 'c.ttf'), renameFont(fs.readFileSync(pick('DejaVuSans.ttf')), 'KT Default Face'));
  const video = path.join(tmp, 'v.mp4'); ff(['-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=8', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', video]);
  const TEXT = 'KT Hamburgefonstiv 0123 AaBbGgQq'; const sub = path.join(tmp, 's.ass'); fs.writeFileSync(sub, assText('KT Drive Test', TEXT));
  const sig = (fam, size, outline) => { const r = reference({ video, sub, t: 5, w: 1280, h: 720, fontsDir: fonts, style: `FontName=${fam},Fontsize=${size},Outline=${outline}`, work: path.join(tmp, 'w') }); return signature(ink(r.with, r.without, 1280, 720), 1280, 720); };
  // («Seen» at one size and outline, «references» at another: what mpv's screenshot and ffmpeg's drawing differ by.)
  const seen = { a: sig('KT Drive Test', 48, 2), b: sig('KT Folder Face', 48, 2), c: sig('KT Default Face', 48, 2) };
  const refs = { a: sig('KT Drive Test', 64, 3), b: sig('KT Folder Face', 64, 3), c: sig('KT Default Face', 64, 3) };
  for (const k of ['a', 'b', 'c']) for (const o of ['a', 'b', 'c']) if (o !== k) { const own = distance(seen[k], refs[k]), oth = distance(seen[k], refs[o]); const v = verdict(own, oth); ok(`${k} told from ${o}`, v.ok, { own: +own.d.toFixed(3), ownAr: +own.ar.toFixed(3), other: +oth.d.toFixed(3) }); }
  fs.rmSync(tmp, { recursive: true, force: true }); console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
}
if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === '--self-test') await selfTest();
