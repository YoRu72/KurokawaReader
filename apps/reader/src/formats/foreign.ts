// Files that are certainly no text and no book the app opens: told by their first bytes, so that they are refused in
// plain words instead of being read as a page of random letters. Two questions: a signature the app knows by name (an
// old Word file, a DjVu scan…), and bytes no text has (control bytes — UTF-16, whose letters are full of them, spared).
import { t, iso } from '../i18n';
import { fileFault } from '../filecheck';

const latin = (b: Uint8Array): string => { let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return s; };

/** Bytes that no text in any 8-bit encoding or in UTF-8 has: more than half a percent of them (tab, line ends, form
 *  feed, and the escapes of the old Japanese encodings, aside). UTF-16, marked or not, is a text when read as one. */
export function binaryBytes(b: Uint8Array): boolean {
  let n = 0;
  for (const x of b) if (x < 9 || (x > 13 && x < 32 && x !== 26 && x !== 27)) n++;
  if (n <= Math.max(2, b.length * 0.005)) return false;
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) return false;
  // (Random bytes read as UTF-16 are letters seven times in ten — the Chinese and Korean blocks are wide —; a text, nearly always.)
  return !['utf-16le', 'utf-16be'].some((enc) => {
    const s = new TextDecoder(enc).decode(b.subarray(0, b.length & ~1));
    return (s.match(/[\p{L}\p{M}\p{N}\p{P}\p{S}\p{Cf}\s]/gu)?.length ?? 0) >= s.length * 0.97;
  });
}

/** What the first bytes say the file is, among the kinds the app cannot open: its name for the reader («RTF»), 'old' for
 *  an old Office file, 'zip' for a zip; null when they say nothing. */
export function signatureOf(b: Uint8Array): string | null {
  const s = latin(b.subarray(0, 64));
  if (s.startsWith('\xd0\xcf\x11\xe0')) return 'old';
  if (s.startsWith('{\\rtf')) return 'RTF';
  if (s.startsWith('AT&TFORM')) return 'DjVu';
  if (s.startsWith('ITSF')) return 'CHM';
  if (s.startsWith('ITOLITLS')) return 'LIT';
  if (s.startsWith('SQLite format 3\0')) return 'SQLite';
  if (/^\0\x01\0\0Standard (Jet|ACE) DB/.test(s)) return 'Access';
  if (s.startsWith('\x1aE\xdf\xa3')) return 'MKV';
  if (s.startsWith('FLV\x01')) return 'FLV';
  if (/^RIFF[^]{4}AVI /.test(s)) return 'AVI';
  if (/^[^]{4}ftypqt/.test(s)) return 'MOV';
  if (/^[^]{4}ftyp(hei|hev|mif1|msf1)/.test(s)) return 'HEIC';
  if (s.startsWith('II*\0') || s.startsWith('MM\0*')) return 'TIFF';
  if (s.startsWith('#!AMR')) return 'AMR';
  if (s.startsWith('\x30\x26\xb2\x75\x8e\x66\xcf\x11')) return 'Windows Media';
  if (s.startsWith('\x7fELF') || (s.startsWith('MZ') && binaryBytes(b))) return 'EXE';
  if (s.startsWith('PK\x03\x04') || s.startsWith('PK\x05\x06')) return 'zip';
  return null;
}

/** The extension of a file squeezed whole (gzip, xz, bzip2: perhaps an archive of pictures without its name), or null. */
export async function squeezed(file: Blob): Promise<string | null> {
  const s = latin(new Uint8Array(await file.slice(0, 6).arrayBuffer()));
  return s.startsWith('\x1f\x8b') ? '.tar.gz' : s.startsWith('\xfd7zXZ\0') ? '.tar.xz' : /^BZh[1-9]/.test(s) ? '.tar.bz2' : null;
}

/** A file that only its type calls a picture: null when this system can show it (a TIFF, a HEIC: some do), else why not. */
export async function pictureWords(file: Blob, name: string): Promise<string | null> {
  try { (await createImageBitmap(file)).close(); return null; } catch { /* said below */ }
  const ext = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1];
  return await foreignWords(file, name) ?? (ext ? t('kindNot', { kind: iso(ext.toUpperCase()) }) : t('kindUnknown'));
}

const OLD: Record<string, [string, string]> = { xls: ['Excel', 'xlsx'], xlt: ['Excel', 'xlsx'], ppt: ['PowerPoint', 'pptx'], pps: ['PowerPoint', 'pptx'], doc: ['Word', 'docx'], dot: ['Word', 'docx'], docx: ['Word', 'docx'] };
/** Why a file whose kind is unknown cannot be opened, in a sentence — null when its bytes do not say what it is. */
export async function foreignWords(file: Blob, name: string): Promise<string | null> {
  const kind = signatureOf(new Uint8Array(await file.slice(0, 4096).arrayBuffer()));
  const ext = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1].toLowerCase() ?? '';
  if (!kind) return null;
  if (kind === 'old') { const o = OLD[ext]; return o ? t('kindOld', { app: iso(o[0]), as: iso(`.${o[1]}`) }) : t('kindUnknown'); }
  if (kind === 'zip' && await fileFault(file, 'x.zip') === 'cut') return t('downloadCut');
  if (kind === 'zip') return /^(apk|xapk|apks|jar|exe)$/.test(ext) ? t('kindNot', { kind: iso(ext.toUpperCase()) }) : t('zipNothing');
  return t('kindNot', { kind: iso(ext === 'bok' ? 'BOK' : kind) });
}
