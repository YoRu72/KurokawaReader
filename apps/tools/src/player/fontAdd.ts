// The guards of «add a font file» (fonts.ts addFontsReport), after REX-Player's FontImporter.kt (Apache-2.0): a file
// is stored only when its first bytes and its table directory are a font's; one file and one batch are bounded; a file
// whose content is already in the app is reported as there (never a second copy); another font of the same name gets
// a free name — «Name (1).ttf» —, so the copy written into mpv's fonts folder (subFont.ts, «kt-<name>») cannot take the
// place of the other's. Each refusal is one file's: the rest of the batch goes on. No DOM here (tests/fontadd.cjs).
import type { FontEntry } from './fonts';

/** One file at most (REX: 64 MB; doubled, so a whole CJK collection — a .ttc of every weight — still fits). */
export const FONT_FILE_MAX = 128 << 20;
/** The fonts newly stored by one choice of files at most (REX: 256 MB; doubled as above). Fonts already there cost nothing. */
export const FONT_BATCH_MAX = 512 << 20;

/** The name of a font's copy in mpv's fonts folder (after «kt-»): the same in subFont.ts familyFile and here. */
export const mpvName = (file: string): string => file.replace(/[^\w.-]/g, '_');
/** Names the app itself writes in mpv's fonts folder (subFont.ts mpvPutFonts; the fonts seeded at start by
 *  KtMpv.seedFonts / fontseed.rs — scripts/fetch-fonts.mjs FONTS): a font added by the user never takes one of them. */
export const RESERVED = ['uthman.ttf', 'latin.ttf', 'NotoSansJP-Regular.otf', 'NotoSansJP-Bold.otf', 'Fredoka-Variable.ttf', 'Vazirmatn-Variable.ttf'];
// (Also the shapes of the set's files — fontSet.ts setFileName — and of a subtitle's fonts — subtitles.ts putForMpv.)
const reservedName = (n: string): boolean => /^(kt-set-\d+-[0-9a-f]{8}\.(ttf|otf)|sub-\w{0,40}-\d+\.ttf)$/i.test(n) ||RESERVED.some((r) => r.toLowerCase() === n.toLowerCase());

const tag = (b: Uint8Array, at = 0): string => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
/** One sfnt's table directory at `off` read whole: at least one table, each inside the file, a «name» table among them. */
function sfntOk(b: Uint8Array, dv: DataView, off: number): boolean {
  if (off + 12 > b.length) return false;
  const v = tag(b, off); if (!(dv.getUint32(off) === 0x00010000 || v === 'OTTO' || v === 'true')) return false;
  const n = dv.getUint16(off + 4); if (n < 1 || n > 512 || off + 12 + n * 16 > b.length) return false;
  let name = false;
  for (let i = 0; i < n; i++) {
    const r = off + 12 + i * 16; const to = dv.getUint32(r + 8), len = dv.getUint32(r + 12);
    if (to + len > b.length) return false; if (tag(b, r) === 'name' && len >= 6) name = true;
  }
  return name;
}
/** Whether these bytes are a font file this app can keep: TrueType / OpenType (its table directory whole, with a
 *  «name» table), a collection (every member so), or WOFF / WOFF2 (their header, the length it gives the file's). */
export function isFontBytes(b: Uint8Array): boolean {
  if (b.length < 12) return false; const dv = new DataView(b.buffer, b.byteOffset, b.byteLength); const s = tag(b);
  if (s === 'wOFF' || s === 'wOF2') return b.length >= 48 && dv.getUint32(8) === b.length && dv.getUint16(12) > 0;
  if (s === 'ttcf') {
    const n = dv.getUint32(8); if (n < 1 || n > 1024 || 12 + n * 4 > b.length) return false;
    for (let i = 0; i < n; i++) if (!sfntOk(b, dv, dv.getUint32(12 + i * 4))) return false;
    return true;
  }
  return sfntOk(b, dv, 0);
}
export const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };

/** «Name.ttf» when no font of the app's (nor a name of the app's own in mpv's folder) has it — compared as mpv's copy
 *  is named, case aside —, else «Name (1).ttf», «Name (2).ttf», … (REX pickFreeTarget); null after 99. */
export function freeName(file: string, taken: string[]): string | null {
  const used = new Set(taken.map((x) => mpvName(x).toLowerCase())); const dot = file.lastIndexOf('.');
  const base = dot > 0 ? file.slice(0, dot) : file, ext = dot > 0 ? file.slice(dot) : '';
  const free = (n: string) => !used.has(mpvName(n).toLowerCase()) && !reservedName(mpvName(n));
  if (free(file)) return file;
  for (let i = 1; i <= 99; i++) { const n = `${base} (${i})${ext}`; if (free(n)) return n; }
  return null;
}

export interface AddFile { name: string; size: number; arrayBuffer(): Promise<ArrayBuffer> }
export interface AddReport { added: FontEntry[]; present: string[]; notFont: string[]; tooBig: string[]; batchFull: string[]; renamed: { from: string; to: string }[] }
export interface AddIo { bytesOf(id: string): Promise<Uint8Array | null>; save(id: string, b: Uint8Array): Promise<void>; newId(): string; families(b: Uint8Array, file: string): string[] }
const FONT_EXT = /\.(ttf|otf|ttc|otc|woff2?)$/i;

/** Each file checked and, when it passes, stored and pushed onto `lib` (the caller saves it). */
export async function addFontFiles(files: AddFile[], lib: FontEntry[], io: AddIo, max = { file: FONT_FILE_MAX, batch: FONT_BATCH_MAX }): Promise<AddReport> {
  const r: AddReport = { added: [], present: [], notFont: [], tooBig: [], batchFull: [], renamed: [] }; let spent = 0;
  for (const f of files) {
    try {
      if (!FONT_EXT.test(f.name)) { r.notFont.push(f.name); continue; }
      if (f.size > max.file) { r.tooBig.push(f.name); continue; }
      const b = new Uint8Array(await f.arrayBuffer());
      if (b.length > max.file) { r.tooBig.push(f.name); continue; }
      if (!isFontBytes(b)) { r.notFont.push(f.name); continue; }
      let there = false;
      for (const x of lib) if (x.size === b.length) { const y = await io.bytesOf(x.id).catch(() => null); if (y && sameBytes(y, b)) { there = true; break; } }
      if (there) { r.present.push(f.name); continue; }
      if (spent + b.length > max.batch) { r.batchFull.push(f.name); continue; }
      const file = freeName(f.name, lib.map((x) => x.file)); if (!file) { r.notFont.push(f.name); continue; }
      const id = io.newId(); await io.save(id, b); spent += b.length;
      const e: FontEntry = { id, file, families: io.families(b, f.name), size: b.length }; lib.push(e); r.added.push(e);
      if (file !== f.name) r.renamed.push({ from: f.name, to: file });
    } catch { r.notFont.push(f.name); }
  }
  return r;
}
