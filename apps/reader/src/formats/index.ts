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

/** Sniff the first bytes when the extension is missing or lying. */
export async function sniffFormat(file: Blob, fileName: string): Promise<Format> {
  const byName = detectFormat(fileName.replace(/\.bin$/i, ''), file.type);
  if (byName !== 'unknown' && byName !== 'txt') return byName;
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const ascii = String.fromCharCode(...head);
  if (ascii.startsWith('%PDF')) return 'pdf';
  if (String.fromCharCode(...new Uint8Array(await file.slice(60, 68).arrayBuffer())) === 'BOOKMOBI') return 'mobi';
  if (ascii.startsWith('ID3') || ascii.startsWith('fLaC') || ascii.startsWith('OggS') || (ascii.slice(4, 8) === 'ftyp' && /M4[AB]|mp4|isom/.test(ascii.slice(8, 12)))) return 'audio';
  // (Archives of pictures by their first bytes, whatever the name says: RAR, 7-Zip, a tar — told apart in src/comic/archives.ts.)
  if (ascii.startsWith('Rar!\x1a\x07') || ascii.startsWith('7z\xbc\xaf\x27\x1c')) return 'cbz';
  if (file.size > 512 && String.fromCharCode(...new Uint8Array(await file.slice(257, 262).arrayBuffer())) === 'ustar') return 'cbz';
  if (head[0] === 0x50 && head[1] === 0x4b) {
    // Some zip: look inside for the tell-tale parts.
    try {
      const JSZip = (await import('jszip')).default;
      const zip = await JSZip.loadAsync(file);
      const names = Object.keys(zip.files);
      if (names.some((n) => n.startsWith('collection.anki2'))) return 'anki';
      if (names.some((n) => n === 'mimetype' || n.startsWith('META-INF/container.xml'))) return 'epub';
      if (names.some((n) => n.startsWith('word/'))) return 'docx';
      if (names.some((n) => n.startsWith('xl/'))) return 'xlsx';
      if (names.some((n) => n.startsWith('ppt/'))) return 'pptx';
      if (names.some((n) => n === 'content.xml')) return 'odt';
      if (names.some((n) => /\.(jpe?g|png|webp)$/i.test(n))) return 'cbz';
    } catch {
      // (A protected zip of pictures: JSZip stops at the directory — opened through libarchive on import.)
      if (/\.zip$/i.test(fileName)) { try { const { zipIsProtected } = await import('../../../../shared/comic-ts/pages'); if (await zipIsProtected(file)) return 'cbz'; } catch { /* ignore */ } }
    }
  }
  if (/^\xff\xd8|^\x89PNG|^GIF8|^RIFF/.test(ascii)) return 'image';
  if (ascii.trimStart().startsWith('<')) {
    const text = await file.slice(0, 2000).text();
    if (/<FictionBook/i.test(text)) return 'fb2';
    if (/<html|<!doctype html/i.test(text)) return 'html';
  }
  return byName === 'unknown' ? 'txt' : byName;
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

