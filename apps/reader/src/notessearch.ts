// Searching the notes page (src/views/notes.ts): every bookmark, note and page note of every book, found by what was
// highlighted, what was written, the book's shown and other titles and its author, and the name a bookmark carries for
// its chapter — folded as the glossary's search folds (src/glossary.ts foldKey: case, width, Arabic marks and hamza
// forms, katakana as hiragana, spaces and punctuation loosened). The text of each entry is folded ONCE (`buildIndex`);
// a query is then only a substring test per entry (`filterIndex`: milliseconds for thousands of notes).
import type { Book } from './db';
import { foldKey, foldMap } from './glossary';
import { titlesOf } from './booktitles';

/** What an entry is: a bookmark, a highlight's note, a PDF highlight's note, a pin on a PDF page, a highlight with no note. */
export type EntryKind = 'bm' | 'hl' | 'pdf' | 'pin' | 'mark';
/** The chips over the list: everything but the bare highlights, or one kind (`marks`: every highlight, noted or not). */
export type Group = 'all' | 'bookmarks' | 'notes' | 'marks';
export interface Entry {
  kind: EntryKind; id: string; createdAt: number;
  /** the highlighted text · the bookmark's chapter name */
  text: string;
  /** the note written · the bookmark's excerpt */
  note: string;
  /** both, folded, with the chapter name */
  key: string;
}
export interface BookEntries { book: Book; /** titles and author, folded */ head: string; entries: Entry[] }

/** Whether the filter chip («Bookmarks», «Notes», «Highlights») lets this kind through. */
export const inGroup = (kind: EntryKind, group: Group): boolean => group === 'marks' ? kind !== 'bm' && kind !== 'pin' : group === 'all' || (kind !== 'mark' && (group === 'bookmarks') === (kind === 'bm'));
/** The words of a query, each folded: an entry has them in any order (the fold takes the spaces out, so split first). */
export const wordsOf = (q: string): string[] => [...new Set(q.split(/\s+/).map((w) => foldKey(w, true)).filter(Boolean))];

/** The entries of the books that have any (the same ones the page lists), each folded once. */
export function buildIndex(books: Book[]): BookEntries[] {
  const out: BookEntries[] = [];
  for (const book of books) {
    const entries: Entry[] = [];
    const add = (kind: EntryKind, id: string, createdAt: number, text: string, note: string) => entries.push({ kind, id, createdAt, text, note, key: foldKey(`${text} ${note}`, true) });
    for (const x of book.bookmarks) add('bm', x.id, x.createdAt, x.label ?? '', x.excerpt ?? '');
    for (const x of book.highlights) add(x.note ? 'hl' : 'mark', x.id, x.createdAt, x.text, x.note ?? '');
    for (const x of book.pdfHighlights ?? []) add(x.note ? 'pdf' : 'mark', x.id, x.createdAt, x.text, x.note ?? '');
    for (const x of book.pins ?? []) add('pin', x.id, x.createdAt, '', x.note);
    if (!entries.length) continue;
    out.push({ book, head: foldKey(`${titlesOf(book).join(' ')} ${book.origTitle ?? ''} ${book.author ?? ''} ${book.origAuthor ?? ''}`, true), entries });
  }
  return out;
}

/** The books' entries matching `q` through the chip `group`: for each book that has any, the ids matching — each word in the
 *  entry, or in the book's titles or author (all of them there: all of the book's entries). A highlight with no note is shown
 *  under its own chip, or when a word looked for is in it. Without a query: every entry of the group. */
export function filterIndex(ix: BookEntries[], q: string, group: Group): Map<string, Set<string>> {
  const words = wordsOf(q);
  const out = new Map<string, Set<string>>();
  for (const b of ix) {
    const rest = words.filter((w) => !b.head.includes(w)); const ids = new Set<string>();
    for (const e of b.entries) if (inGroup(e.kind, group) && rest.every((w) => e.key.includes(w)) && (e.kind !== 'mark' || group === 'marks' || words.some((w) => e.key.includes(w)))) ids.add(e.id);
    if (ids.size) out.set(b.book.id, ids);
  }
  return out;
}

/** `text` with every place that has one of the words marked. */
export function marked(text: string, words: string | string[], mark: (s: string) => Node): (string | Node)[] {
  const list = ([] as string[]).concat(words).filter(Boolean); if (!list.length) return [text];
  const m = foldMap(text), at: [number, number][] = [];
  for (const w of list) for (let i = m.f.indexOf(w); i >= 0; i = m.f.indexOf(w, i + w.length)) at.push([m.from[i], m.to[i + w.length - 1]]);
  at.sort((a, b) => a[0] - b[0]);
  // (Words side by side as they were typed: one mark over them.)
  for (let i = at.length - 1; i > 0; i--) if (!text.slice(at[i - 1][1], at[i][0]).trim()) { at[i - 1][1] = Math.max(at[i - 1][1], at[i][1]); at.splice(i, 1); }
  const out: (string | Node)[] = []; let done = 0;
  for (const [a, b] of at) { if (a < done) continue; out.push(text.slice(done, a), mark(text.slice(a, b))); done = b; }
  out.push(text.slice(done)); return out;
}
/** Where in `text` the first of the words is found (-1: none of them). */
export function matchStart(text: string, words: string | string[]): number { const m = foldMap(text); const at = ([] as string[]).concat(words).filter(Boolean).map((w) => m.f.indexOf(w)).filter((i) => i >= 0); return at.length ? m.from[Math.min(...at)] : -1; }
/** The other titles of a book (not the shown one) that hold what is looked for: shown on a line of their own. */
export function otherTitleHits(book: Book, words: string | string[]): string[] {
  const shown = foldKey(book.title, true), left = ([] as string[]).concat(words).filter((w) => w && !shown.includes(w)); if (!left.length) return [];
  const all = [...titlesOf(book).slice(1), ...(book.origTitle && book.origTitle !== book.title ? [book.origTitle] : [])];
  return [...new Set(all)].filter((x) => { const k = foldKey(x, true); return left.some((w) => k.includes(w)); });
}
export { foldKey };
