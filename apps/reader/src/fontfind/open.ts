// The book open now, for what looks after its fonts: told by the reader (src/views/reader.ts), read by the font sheet and
// the reading options. Small, and alone in the start; the rest of src/fontfind comes when it is asked for.
import type { Book } from '../db';
import type { PdfViewer } from '../formats/pdf';

export interface OpenBook { kind: 'text' | 'pdf'; books: Book[]; /** The element its text stands in. */ root: HTMLElement; viewer?: PdfViewer; file(b: Book): Promise<Blob | null> }
let now: OpenBook | null = null;
/** The number of its fonts that are not in it (null: not looked at yet). */
let lacks: number | null = null;
const subs = new Set<() => void>();
export const openBook = (): OpenBook | null => now;
export const lackCount = (): number | null => lacks;
export function setLackCount(n: number): void { if (n !== lacks) { lacks = n; for (const f of subs) f(); } }
export const onOpenBook = (fn: () => void): (() => void) => { subs.add(fn); return () => { subs.delete(fn); }; };
/** Told open; the answer closes it (and lets go of the fonts put in for it). */
export function setOpenBook(b: OpenBook): () => void {
  now = b; lacks = null; for (const f of subs) f();
  return () => { if (now !== b) return; now = null; lacks = null; for (const f of subs) f(); if (worn) void import('./missing').then((m) => m.closed()); };
}
/** Something was loaded for a book: asked to tidy when it closes. */
let worn = false; export const noteWorn = (): void => { worn = true; };
/** Whether a book's missing fonts are looked for by themselves (engine.ts findPrefs, read here without it). */
export const looksByItself = (): boolean => { try { return (JSON.parse(localStorage.getItem('kr.fontFind') ?? '{}') as { auto?: boolean }).auto === true; } catch { return false; } };
