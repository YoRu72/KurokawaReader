// The fonts and media of mpvwin.mjs's font phase, made on the runner (windrive-prep.sh) — no font file is committed and
// none is downloaded: each test font is a copy of a font the machine already has (Windows' own), renamed to a family no
// machine has, so a subtitle drawn in it can only have come from where the test put it.
//   node tests/drive/mkfonts.mjs <out dir> <base video> <portable copy dir>   (windrive-prep.sh)
//   node tests/drive/mkfonts.mjs --self-test                                 (Linux: the renamer and the UU-encoder)
// <out>/KTDriveTest.ttf            «KT Drive Test»: added to the app, chosen for subtitles, then removed
// <out>/not-a-font.ttf             words, named .ttf: refused
// <out>/fontdir/KTFolderFace.ttf   «KT Folder Face»: the fonts folder chosen in the settings
// <out>/plain.mp4 + plain.srt      a plain subtitle (drawn in the chosen font)
// <out>/folder.mp4 + folder.ass    a styled subtitle naming «KT Folder Face»
// <out>/embedded.mp4 + embedded.ass  a styled subtitle with «KT Embedded Face» in its own [Fonts] part
// <out>/attached.mkv               a styled track naming «KT Attached Face», that font attached to the .mkv
// <portable>/fonts/KTSeedProbe.ttf «KT Seed Probe»: a font «carried by the program» (seeded at start, fontseed.rs; on
//                                  Android the APK's assets/fonts, KtMpv.seedFonts)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const u16 = (b, o) => b.readUInt16BE(o); const u32 = (b, o) => b.readUInt32BE(o);
const sum = (b) => { let s = 0; for (let i = 0; i < b.length; i += 4) s = (s + (((b[i] ?? 0) << 24) >>> 0) + ((b[i + 1] ?? 0) << 16) + ((b[i + 2] ?? 0) << 8) + (b[i + 3] ?? 0)) >>> 0; return s; };
const pad4 = (b) => (b.length % 4 ? Buffer.concat([b, Buffer.alloc(4 - (b.length % 4))]) : b);
const utf16be = (s) => { const o = Buffer.alloc(s.length * 2); for (let i = 0; i < s.length; i++) o.writeUInt16BE(s.charCodeAt(i), i * 2); return o; };

/** The one line every subtitle of the font phase shows (the pixel proof compares like with like). */
export const LINE = 'KT Hamburgefonstiv 0123 AaBbGgQq';
/** The PostScript name a family gets here: «KT Drive Test» → KTDriveTest-Regular. */
export const psName = (family) => `${family.replace(/[^A-Za-z0-9]/g, '')}-Regular`;
/** A single TrueType/OpenType font (not a collection) with its whole name table replaced: family `family`, style
 *  Regular, full name `family`, PostScript name psName(family) — Windows Unicode English records only. DSIG dropped (the
 *  signature no longer holds); table checksums and head's checkSumAdjustment made again. */
export function renameFont(src, family) {
  const ver = u32(src, 0); if (ver !== 0x00010000 && ver !== 0x4f54544f && ver !== 0x74727565) throw new Error('not a single sfnt font');
  const n = u16(src, 4); const tables = [];
  for (let i = 0; i < n; i++) { const r = 12 + i * 16; const tag = src.toString('latin1', r, r + 4); tables.push({ tag, data: Buffer.from(src.subarray(u32(src, r + 8), u32(src, r + 8) + u32(src, r + 12))) }); }
  const recs = [[1, family], [2, 'Regular'], [3, `${psName(family)};KT drive test`], [4, family], [6, psName(family)]];
  const strs = recs.map(([, s]) => utf16be(s)); const head = 6 + recs.length * 12; const name = Buffer.alloc(head + strs.reduce((a, s) => a + s.length, 0));
  name.writeUInt16BE(0, 0); name.writeUInt16BE(recs.length, 2); name.writeUInt16BE(head, 4);
  let off = 0; recs.forEach(([id], i) => { const r = 6 + i * 12; name.writeUInt16BE(3, r); name.writeUInt16BE(1, r + 2); name.writeUInt16BE(0x409, r + 4); name.writeUInt16BE(id, r + 6); name.writeUInt16BE(strs[i].length, r + 8); name.writeUInt16BE(off, r + 10); strs[i].copy(name, head + off); off += strs[i].length; });
  const out = tables.filter((t) => t.tag !== 'DSIG').map((t) => (t.tag === 'name' ? { tag: t.tag, data: name } : t));
  if (!out.some((t) => t.tag === 'name')) out.push({ tag: 'name', data: name });
  out.sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
  const hd = out.find((t) => t.tag === 'head'); if (hd) hd.data.writeUInt32BE(0, 8);
  const m = out.length; let es = 0; while (1 << (es + 1) <= m) es++;
  const dir = Buffer.alloc(12 + m * 16); dir.writeUInt32BE(ver, 0); dir.writeUInt16BE(m, 4); dir.writeUInt16BE((1 << es) * 16, 6); dir.writeUInt16BE(es, 8); dir.writeUInt16BE(m * 16 - (1 << es) * 16, 10);
  let at = dir.length; const body = [];
  out.forEach((t, i) => { const r = 12 + i * 16; dir.write(t.tag, r, 'latin1'); dir.writeUInt32BE(sum(pad4(t.data)), r + 4); dir.writeUInt32BE(at, r + 8); dir.writeUInt32BE(t.data.length, r + 12); const p = pad4(t.data); body.push(p); at += p.length; });
  const file = Buffer.concat([dir, ...body]);
  if (hd) { const r = out.indexOf(hd); const o = u32(dir, 12 + r * 16 + 8); file.writeUInt32BE((0xb1b0afba - sum(file)) >>> 0, o + 8); }
  return file;
}
/** The UU-encoding of a styled subtitle's [Fonts] part, as libass reads it (src/player/assFonts.ts decodes it): three
 *  bytes as four characters of 6 bits + 33, a last one or two bytes as two or three characters; lines of 80. */
export function uuencode(b) {
  let s = ''; let i = 0; const c = (v) => String.fromCharCode((v & 63) + 33);
  for (; i + 3 <= b.length; i += 3) { const x = (b[i] << 16) | (b[i + 1] << 8) | b[i + 2]; s += c(x >> 18) + c(x >> 12) + c(x >> 6) + c(x); }
  if (b.length - i === 1) { const x = b[i]; s += c(x >> 2) + c((x & 3) << 4); }
  else if (b.length - i === 2) { const x = (b[i] << 10) | (b[i + 1] << 2); s += c(x >> 12) + c(x >> 6) + c(x); }
  return s.match(/.{1,80}/g).join('\n');
}
/** A styled subtitle, one line over the whole length in `family`; `fonts`: a [Fonts] part ([file name, bytes]). */
export function assText(family, text, fonts = null) {
  return ['[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 1280', 'PlayResY: 720', '',
    '[V4+ Styles]', 'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,${family},64,&H0000FFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,3,1,2,40,40,60,1`, '',
    ...(fonts ? ['[Fonts]', `fontname: ${fonts[0]}`, uuencode(fonts[1]), ''] : []),
    '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    `Dialogue: 0,0:00:00.00,9:00:00.00,Default,,0,0,0,,${text}`, ''].join('\r\n');
}

// (Windows' own fonts, each test font from a different-looking one, so the pictures tell them apart.)
// (On Linux — the Android drive's ubuntu runner, androdrive-prep.sh —: the runner's own DejaVu and Liberation faces,
// found anywhere under the font folders.)
const WANT = {
  drive: ['consola.ttf', 'cour.ttf', 'lucon.ttf', 'DejaVuSansMono.ttf', 'LiberationMono-Regular.ttf'], folder: ['georgia.ttf', 'times.ttf', 'pala.ttf', 'DejaVuSerif.ttf', 'LiberationSerif-Regular.ttf'],
  embedded: ['comic.ttf', 'segoepr.ttf', 'impact.ttf', 'DejaVuSans-Bold.ttf', 'LiberationSans-Bold.ttf'],
  attached: ['impact.ttf', 'trebuc.ttf', 'courbd.ttf', 'DejaVuSerif-Bold.ttf', 'LiberationMono-Bold.ttf', 'LiberationSerif-Bold.ttf'], seed: ['verdana.ttf', 'tahoma.ttf', 'arial.ttf', 'DejaVuSans.ttf', 'LiberationSans-Regular.ttf'],
};
/** Every file under `dirs` (a few levels down), by its name. */
function index(dirs) {
  const m = new Map(); const walk = (d, depth) => { let ks = []; try { ks = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const k of ks) { const f = path.join(d, k.name); if (k.isDirectory() && depth < 4) walk(f, depth + 1); else if (k.isFile() && !m.has(k.name)) m.set(k.name, f); } };
  for (const d of dirs) walk(d, 0); return m;
}
function pick(files, names, used) {
  for (const n of names) { const f = files.get(n); if (f && !used.has(f)) { used.add(f); return f; } }
  throw new Error('none of ' + names.join(', ') + ' among ' + files.size + ' font files');
}

function make(out, base, portable, fontDirs) {
  fs.mkdirSync(path.join(out, 'fontdir'), { recursive: true }); fs.mkdirSync(path.join(portable, 'fonts'), { recursive: true });
  const used = new Set(); const src = {}; const files = index(fontDirs); for (const k of Object.keys(WANT)) src[k] = pick(files, WANT[k], used);
  const mk = (k, fam) => { const b = renameFont(fs.readFileSync(src[k]), fam); console.log(`${fam} ← ${path.basename(src[k])} (${b.length} bytes)`); return b; };
  fs.writeFileSync(path.join(out, 'KTDriveTest.ttf'), mk('drive', 'KT Drive Test'));
  fs.writeFileSync(path.join(out, 'not-a-font.ttf'), Buffer.from('This is a text file with a font\'s name, not a font.\n'.repeat(40)));
  fs.writeFileSync(path.join(out, 'fontdir', 'KTFolderFace.ttf'), mk('folder', 'KT Folder Face'));
  fs.writeFileSync(path.join(portable, 'fonts', 'KTSeedProbe.ttf'), mk('seed', 'KT Seed Probe'));
  const emb = mk('embedded', 'KT Embedded Face'); const att = mk('attached', 'KT Attached Face');
  const ffmpeg = (a) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a], { stdio: 'inherit' });
  // (Each video 30 s of the drive's test picture, its subtitle beside it — loaded with it, as a reader's would be.)
  for (const v of ['plain', 'folder', 'embedded']) ffmpeg(['-i', base, '-t', '30', '-c', 'copy', path.join(out, `${v}.mp4`)]);
  fs.writeFileSync(path.join(out, 'plain.srt'), `1\r\n00:00:00,000 --> 09:00:00,000\r\n${LINE}\r\n\r\n`);
  fs.writeFileSync(path.join(out, 'folder.ass'), assText('KT Folder Face', LINE));
  fs.writeFileSync(path.join(out, 'embedded.ass'), assText('KT Embedded Face', LINE, ['KTEmbeddedFace.ttf', emb]));
  const tmp = path.join(out, 'attach-src'); fs.mkdirSync(tmp, { recursive: true });
  fs.writeFileSync(path.join(tmp, 'attached.ass'), assText('KT Attached Face', LINE)); fs.writeFileSync(path.join(tmp, 'KTAttachedFace.ttf'), att);
  ffmpeg(['-i', base, '-i', path.join(tmp, 'attached.ass'), '-t', '30', '-map', '0:v', '-map', '0:a?', '-map', '1:s', '-c', 'copy', '-metadata:s:s:0', 'language=eng', '-disposition:s:0', 'default',
    '-attach', path.join(tmp, 'KTAttachedFace.ttf'), '-metadata:s:t:0', 'mimetype=application/x-truetype-font', '-metadata:s:t:0', 'filename=KTAttachedFace.ttf', path.join(out, 'attached.mkv')]);
  fs.rmSync(tmp, { recursive: true, force: true });
}

// ---- the self-test (Linux): renamed fonts read back by fc-scan, the UU part decoded by the app's own reader
async function selfTest() {
  const here = path.dirname(fileURLToPath(import.meta.url)); const fixture = path.join(here, '..', 'fixtures', 'Caladea-Bold.ttf');
  const tmp = fs.mkdtempSync(path.join((await import('node:os')).tmpdir(), 'mkfonts-')); let bad = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : '  ' + JSON.stringify(x))); if (!c) bad++; };
  const f = path.join(tmp, 'KTDriveTest.ttf'); fs.writeFileSync(f, renameFont(fs.readFileSync(fixture), 'KT Drive Test'));
  const scan = execFileSync('fc-scan', ['--format', '%{family}|%{style}|%{postscriptname}|%{fullname}', f]).toString();
  ok('fc-scan reads the new names', scan === 'KT Drive Test|Regular|KTDriveTest-Regular|KT Drive Test', scan);
  const b = fs.readFileSync(f); ok('whole-file checksum 0xB1B0AFBA', sum(b) === 0xb1b0afba, sum(b).toString(16));
  const esb = await import(path.join(here, '..', '..', 'node_modules', 'esbuild', 'lib', 'main.js')).then((m) => m.default ?? m);
  const load = async (rel) => { const r = await esb.build({ entryPoints: [path.join(here, '..', '..', 'src', rel)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', r.outputFiles[0].text)(mod, mod.exports, () => ({})); return mod.exports; };
  const A = await load('player/assFonts.ts'); const FA = await load('player/fontAdd.ts');
  for (const len of [b.length, 1, 2, 3, 100, 101, 102]) { const part = b.subarray(0, len); const got = A.assSectionFonts(assText('KT Embedded Face', 'x', ['KTEmbeddedFace.ttf', part])); ok(`[Fonts] part of ${len} bytes decoded as written`, got.length === (len > 12 ? 1 : 0) && (len <= 12 || Buffer.compare(Buffer.from(got[0].bytes), part) === 0), got.map((x) => x.bytes.length)); }
  ok('the app takes the renamed font as a font', FA.isFontBytes(new Uint8Array(b)) === true);
  ok('…and the words file as not one', FA.isFontBytes(new Uint8Array(Buffer.from('This is a text file with a font\'s name, not a font.\n'.repeat(40)))) === false);
  // (libass itself, through ffmpeg's subtitles filter: the [Fonts] face used for a family nothing else has.)
  const emb = renameFont(fs.readFileSync(fixture), 'KT Embedded Face'); const ass = path.join(tmp, 'e.ass'); fs.writeFileSync(ass, assText('KT Embedded Face', 'KT embedded line', ['KTEmbeddedFace.ttf', emb]));
  let log = ''; try { log = execFileSync('sh', ['-c', `ffmpeg -hide_banner -v verbose -f lavfi -i color=black:s=640x360:d=1 -vf subtitles=${ass} -frames:v 1 -f null - 2>&1`]).toString(); } catch (e) { log = String(e.stdout || e); }
  const sel = log.split('\n').filter((l) => /fontselect/.test(l)); console.log('   ' + sel.join('\n   '));
  ok('libass (ffmpeg) draws the [Fonts] face', sel.some((l) => /\(KT Embedded Face, \d+, \d+\) -> .*KTEmbeddedFace-Regular/.test(l)), sel);
  fs.rmSync(tmp, { recursive: true, force: true }); console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--self-test') await selfTest();
  else {
    const [out, base, portable] = process.argv.slice(2).map((x) => path.resolve(x)); if (!out || !base || !portable) { console.error('usage: mkfonts.mjs <out> <base video> <portable dir>'); process.exit(2); }
    const win = process.env.WINDIR || 'C:\\Windows'; const sys = process.platform === 'win32' ? [path.join(win, 'Fonts')] : ['/usr/share/fonts', '/usr/local/share/fonts']; make(out, base, portable, [...sys, ...(process.env.KT_FONT_DIRS ? process.env.KT_FONT_DIRS.split(path.delimiter) : [])]);
    console.log(fs.readdirSync(out).join(' '));
  }
}
