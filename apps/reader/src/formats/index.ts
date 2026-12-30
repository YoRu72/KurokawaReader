import type { Format } from '../db';
import type { Handler, FlowHandler, BookMeta } from './types';
import { titleFromFileName } from './types';
import { detectFormat } from './detect';
export { detectFormat, SUPPORTED_ACCEPT } from './detect';
import { epubHandler } from './epub';
import { docxHandler } from './docx';
import { xlsxHandler, csvHandler } from './sheet';
import { pptxHandler } from './pptx';
import { txtHandler, mdHandler, htmlHandler } from './text';
import { fb2Handler, odtHandler, cbzHandler, imageHandler } from './misc';
import { pdfMeta } from './pdf';
import { mobiHandler } from './mobi';
import { readAudioMeta } from './audio';
import { shamelaHandler } from './shamela';
import { webnovelHandler } from './webnovel';
import { prewarmEpub } from './epub';
import { binaryBytes, foreignWords, pictureWords, signatureOf } from './foreign';
import { fileFault } from '../filecheck';
import { t } from '../i18n';
import type { SourcedFile } from '../library';

/**
 * Warm up what opening `book` will need, while the library is idle: the parsed EPUB
 * package, or the pdf.js chunk and worker. Cheap, and makes the next open feel instant.
 */
export function prewarm(book: { id: string; format: Format }, getFile: () => Promise<Blob | undefined>): void {
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  const idle = (fn: () => void) => (w.requestIdleCallback ? w.requestIdleCallback(fn, { timeout: 2500 }) : window.setTimeout(fn, 400));
  idle(() => {
    if (book.format === 'pdf') { void import('./pdf').then((m) => m.loadPdfjs()).catch(() => {}); return; }
    if (book.format === 'epub') void getFile().then((f) => { if (f) prewarmEpub(f, book.id); }).catch(() => {});
  });
}

/** What a zip is, by the names inside it: a book of a known kind, pictures (a comic), 'unknown' for a program's package —
 *  or null when nothing in it says. */
export function zipKind(names: string[]): Format | null {
  const has = (f: (n: string) => boolean) => names.some(f);
  if (has((n) => n === 'AndroidManifest.xml')) return 'unknown';
  if (has((n) => n.startsWith('collection.anki2'))) return 'anki';
  if (has((n) => n.startsWith('META-INF/container.xml'))) return 'epub';
  if (has((n) => n === 'content.xml')) return 'odt';
  if (has((n) => n === 'mimetype')) return 'epub';
  if (has((n) => n.startsWith('word/'))) return 'docx';
  if (has((n) => n.startsWith('xl/'))) return 'xlsx';
  if (has((n) => n.startsWith('ppt/'))) return 'pptx';
  if (has((n) => /\.(jpe?g|png|webp)$/i.test(n))) return 'cbz';
  return null;
}

/** A file's kind by its first bytes when its extension is missing or plainly contradicted by them; 'unknown' for what is
 *  certainly no text and none of the kinds the app opens. */
export async function sniffFormat(file: Blob, fileName: string): Promise<Format> {
  const byName = detectFormat(fileName.replace(/\.bin$/i, ''), file.type);
  const known = byName !== 'unknown' && byName !== 'txt';
  const head = new Uint8Array(await file.slice(0, known ? 64 : 4096).arrayBuffer());
  const ascii = String.fromCharCode(...head.subarray(0, 12));
  if (ascii.startsWith('%PDF')) return 'pdf';
  const zipped = head[0] === 0x50 && head[1] === 0x4b;
  const sign = signatureOf(head);
  // (A name of a known kind is believed, but for what its first bytes plainly say otherwise: a zip under a PDF's or a
  // Kindle book's name, one of the kinds told by name in foreign.ts.)
  if (known && !(zipped && (byName === 'pdf' || byName === 'mobi'))) return sign && /^(old|RTF|DjVu|CHM|AMR|Windows Media)$/.test(sign) ? 'unknown' : byName;
  if (String.fromCharCode(...new Uint8Array(await file.slice(60, 68).arrayBuffer())) === 'BOOKMOBI') return 'mobi';
  if (ascii.startsWith('ID3') || ascii.startsWith('fLaC') || ascii.startsWith('OggS') || /^RIFF[^]{4}WAVE/.test(ascii) || (ascii.slice(4, 8) === 'ftyp' && /M4[AB]|mp4|isom/.test(ascii.slice(8, 12)))) return 'audio';
  // (Archives of pictures by their first bytes, whatever the name says: RAR, 7-Zip, a tar — told apart in src/comic/archives.ts.)
  if (ascii.startsWith('Rar!\x1a\x07') || ascii.startsWith('7z\xbc\xaf\x27\x1c')) return 'cbz';
  if (file.size > 512 && String.fromCharCode(...new Uint8Array(await file.slice(257, 262).arrayBuffer())) === 'ustar') return 'cbz';
  if (zipped) {
    // Some zip: look inside for the tell-tale parts.
    try {
      const JSZip = (await import('jszip')).default;
      const kind = zipKind(Object.keys((await JSZip.loadAsync(file)).files));
      if (kind) return kind;
    } catch {
      // (A protected zip of pictures: JSZip stops at the directory — opened through libarchive on import.)
      if (/\.zip$/i.test(fileName)) { try { const { zipIsProtected } = await import('../../../../shared/comic-ts/pages'); if (await zipIsProtected(file)) return 'cbz'; } catch { /* ignore */ } }
    }
    if (known) return byName;
  }
  if (/^\xff\xd8|^\x89PNG|^GIF8|^RIFF[^]{4}WEBP/.test(ascii)) return 'image';
  if (ascii.trimStart().startsWith('<')) {
    const text = await file.slice(0, 2000).text();
    if (/<FictionBook/i.test(text)) return 'fb2';
    if (/<html|<!doctype html/i.test(text)) return 'html';
  }
  // (No kind found: a text — unless its bytes are certainly not one. A file named .txt is believed over a few odd bytes.)
  if (sign || (byName === 'unknown' && binaryBytes(head))) return 'unknown';
  return byName === 'unknown' ? 'txt' : byName;
}

/** The format a file is imported as — or an error with the plain words for why it cannot be: nothing in it, a web page
 *  saved under a book's name, a kind the app does not open. `krFormat` (chosen in «Open as…», or a backup's own record)
 *  stands where the bytes do not say; a kind they do say wins. */
export async function formatOf(file: SourcedFile): Promise<Format> {
  const said = file.krFormat;
  if (!file.size && !said) throw new Error(t('fileEmpty'));
  const kind = await sniffFormat(file, file.name);
  if (kind === 'unknown') { if (said) return said; throw new Error(await foreignWords(file, file.name) ?? t('kindUnknown')); }
  if (!said && !/^(html|txt|md|csv)$/.test(kind) && await fileFault(file, file.name) === 'page') throw new Error(t('downloadGotPage'));
  if (!said && kind === 'image' && detectFormat(file.name) === 'unknown' && !/svg/.test(file.type)) { const no = await pictureWords(file, file.name); if (no) throw new Error(no); }
  return kind;
}

const HANDLERS: Partial<Record<Format, Handler>> = {
  epub: epubHandler, docx: docxHandler, xlsx: xlsxHandler, csv: csvHandler, pptx: pptxHandler,
  txt: txtHandler, md: mdHandler, html: htmlHandler, fb2: fb2Handler, odt: odtHandler, cbz: cbzHandler, image: imageHandler,
  pdf: { kind: 'pdf', format: 'pdf', readMeta: pdfMeta },
  mobi: mobiHandler,
  shamela: shamelaHandler,
  webnovel: webnovelHandler,
  anki: { kind: 'deck', format: 'anki', readMeta: async (file) => { const { deckMeta } = await import('../anki'); const m = await deckMeta(file); return { title: m.title, pageCount: m.cards }; } },
  audio: { kind: 'audio', format: 'audio', readMeta: async (file, name) => { const m = await readAudioMeta(file, name); return { title: m.title, author: m.author, cover: m.cover }; } },
};

export function handlerFor(format: Format): Handler | undefined {
  return HANDLERS[format];
}

export function flowHandlerFor(format: Format): FlowHandler | undefined {
  const h = HANDLERS[format];
  return h && h.kind === 'flow' ? h : undefined;
}

export async function readMeta(file: Blob, fileName: string, format: Format): Promise<BookMeta> {
  const h = HANDLERS[format];
  if (!h) return { title: titleFromFileName(fileName) };
  try {
    const m = await h.readMeta(file, fileName);
    return { ...m, title: m.title?.trim() || titleFromFileName(fileName) };
  } catch (err) {
    console.warn('[kurokawa] metadata failed for', fileName, err);
    return { title: titleFromFileName(fileName) };
  }
}

