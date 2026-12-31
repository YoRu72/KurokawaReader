// IndexedDB storage for the library. Two stores: `books` (metadata, progress,
// bookmarks, highlights) and `files` (the raw file blobs). Everything stays on
// the device; nothing is ever uploaded.

export type Format =
  | 'epub' | 'pdf' | 'docx' | 'xlsx' | 'csv' | 'pptx' | 'txt' | 'md' | 'html'
  | 'fb2' | 'odt' | 'cbz' | 'image' | 'mobi' | 'anki' | 'audio' | 'shamela' | 'webnovel' | 'series' | 'unknown';

export interface Locator {
  /** Which opened document (book id). */
  bookId: string;
  /** Index of the top-visible block inside that document's content. */
  block?: number;
  /** Fraction (0–1) scrolled through that block. */
  offset?: number;
  /** A plain text's place: 2 when its blocks are counted as now (a line of only spaces parts paragraphs too);
   *  unset on one kept before, counted over the larger paragraphs then (formats/shared.ts oldParagraphStarts). */
  split?: 2;
  /** Anchor id, when the position comes from a TOC entry or a search hit. */
  anchor?: string;
  /** PDF page number (1-based). */
  page?: number;
  /** Chapter index inside the book (chapter-by-chapter mode). */
  chapter?: number;
  /** Index of the contents entry the position is under. */
  toc?: number;
  /** Overall fraction through the document, for the progress bar. */
  pct: number;
}

/** A linked file: a content:// / file:// URI on Android, a path on the desktop. */
/** The reserved tag that marks favourites (shown with a heart, sorted first; it syncs and backs up like any tag). */
export const FAV_TAG = '★';
/** «To read»: a shelf of what is lined up next (ReadEra's To Read list), a tag kept apart from the user's own. */
export const TOREAD_TAG = '◷';

export interface FileSource { uri?: string; tree?: string; path?: string }

export interface Bookmark {
  id: string;
  label: string;
  excerpt?: string;
  locator: Locator;
  createdAt: number;
}

/** A stroke of ink on a PDF page: points as fractions of the page (x, y, x, y…), the width as a fraction of its width. */
export interface InkStroke { id: string; page: number; color: string; w: number; pts: number[]; createdAt: number }

/** A note pinned to a point on a PDF page (x, y as fractions of the page). */
export interface PdfNote { id: string; page: number; x: number; y: number; note: string; color: Highlight['color']; createdAt: number }

/** A text highlight on a PDF page. Rects are fractions of the page: [x, y, width, height]. */
export interface PdfHighlight { id: string; page: number; rects: [number, number, number, number][]; text: string; color: Highlight['color']; note?: string; noteAt?: number; createdAt: number }

export interface Highlight {
  id: string;
  text: string;
  /** Anchor of the chapter / block the highlight lives in (none: the whole book — one across chapters). */
  anchor?: string;
  /** Where it is among the places its words have there (ui/selection TextPlace): which of them, counted from 0, and a
   *  little of the text before and after it. Missing on highlights made before 0.60.25 (found at the first place). */
  at?: number;
  before?: string;
  after?: string;
  color: 'amber' | 'rose' | 'mint' | 'sky' | 'violet';
  note?: string;
  noteAt?: number;
  createdAt: number;
}

export interface ReadingDay { ms: number; pct: number; words: number; sessions?: number; pages?: number }
export interface ReadingStats { ms: number; words: number; pages?: number; sessions?: number; sessionAt?: number; days: Record<string, ReadingDay>; bookWords?: number; bookChars?: number }
/** Reading counted by one device (or before devices kept theirs apart): the counters of ReadingStats only. */
export type StatsPart = Pick<ReadingStats, 'ms' | 'words' | 'pages' | 'sessions' | 'days'>;
/** How a book's statistics are made up across devices (sync): `stats` is base + own + every other device's part,
 *  each part only ever growing, so a merge takes the larger of each and never counts one twice.
 *  `dev`: this device (its `own` counted since); `base`: what all devices had counted before they kept parts
 *  apart (the larger of theirs); `by`: the other devices' parts, as last seen; `floor`: the whole statistics
 *  an earlier version wrote (the total is never less). */
export interface StatsSync { dev: string; own: StatsPart; base: StatsPart; by: Record<string, StatsPart>; floor?: StatsPart }

export interface Folder { id: string; name: string; createdAt: number }
/** A tag the user created; kept even while no book carries it (meta 'tags'). */
export interface TagDef { name: string; createdAt: number }

/** A piece of a book's text kept for searching: a chapter, a PDF's page. `pages`: where each printed page begins in it, by
 *  volume and number («2/45»: a Shamela book). `away`: how many of its pages are not on the device. */
export interface TextUnit { label: string; text: string; pages?: [number, string][]; away?: number }
export interface Book {
  id: string;
  folderId?: string;
  /** When the book was last put in a folder or taken out of one (sync: the later move wins). */
  folderAt?: number;
  tags?: string[];
  tagsAt?: number;
  stats?: ReadingStats;
  statsSync?: StatsSync;
  /** The title shown: the reader's own, or the file's. */
  title: string;
  /** Every title the reader keeps, the shown one first (unset: only `title`). */
  titles?: string[];
  /** The title the file came with, kept once the reader sets another. */
  origTitle?: string;
  /** The author shown: the reader's own, or the file's. */
  author?: string;
  /** The author the file came with (`null`: it had none), kept once the reader sets or changes it. */
  origAuthor?: string | null;
  /** When the titles or author were last set (sync: the later wins). */
  namesAt?: number;
  language?: string;
  format: Format;
  fileName: string;
  mime?: string;
  size: number;
  addedAt: number;
  lastOpenedAt?: number;
  cover?: Blob;
  /** The cover the file came with, kept while a picture of the reader's own is in its place (`null`: it had none). */
  coverOrig?: Blob | null;
  pageCount?: number;
  /** A comic made into a CBZ on import from another archive: «RAR», «7Z», «TAR»… (the details view says so). */
  madeFrom?: string;
  /** The name and size the file came with, when what is kept has others (a ZIP or a CBR made into a CBZ, a file without
   *  an extension): how the same file is known when it comes again — src/relink.ts. */
  arrived?: { name: string; size: number };
  progress?: Locator;
  progressAt?: number;
  /** Marked read (or marked not read though its progress is at the end); unset: by progress. */
  done?: boolean;
  doneAt?: number;
  /** The reader's own rating, 1–5 stars. */
  rating?: number;
  ratingAt?: number;
  /** The reader's own words about the book. */
  review?: string;
  reviewAt?: number;
  /** Chapters marked read by hand on the book's page: every contents entry up to this index. */
  readToc?: number;
  readTocAt?: number;
  /** Chapters marked read (1) or unread (0) by hand, by contents index — over and above the position. */
  chapterMarks?: Record<string, 0 | 1>;
  chapterMarksAt?: number;
  /** Chapters bookmarked (as LNReader and Mihon bookmark chapters), by contents index. */
  chapterStars?: Record<string, 1>;
  /** How many chapters the book really has, as the reader says (a contents list carries covers, credits…). */
  chapters?: number;
  chaptersAt?: number;
  /** The book's entry on a tracking service (AniList), kept with it. */
  track?: import('./anilist').Track;
  /** The AniList review being written (kept as typed, cleared once published; carried by backups). */
  alDraft?: { summary: string; body: string; score: number; private: boolean; at: number };
  /** The publisher's blurb, when the file carries one. */
  description?: string;
  bookmarks: Bookmark[];
  highlights: Highlight[];
  pins?: PdfNote[];
  ink?: InkStroke[];
  /** Where the file lives when it is linked instead of copied into the app (scan import). */
  source?: FileSource;
  /** A book from an online source (a Shamela book read from the site, a novel from an extension): where it
   *  came from, and whether its text still lives there (`online`) or has been fetched into its file; for a
   *  novel, how many chapters arrived since it was last opened and when the site was last asked. */
  /** `link`: for a series kept in the library without its volumes (format 'series'), the page of the source
   *  it opens — its volumes fetched from there, when wanted. */
  /** `every`/`lastAt`: how often the novel's chapters come out (the middle gap between its latest ones) and when
   *  its latest came — the smart update checks ask it again only near its next; `finished`: the site says so. */
  remote?: { source: string; id: string; online?: boolean; newChapters?: number; checkedAt?: number; chapterCount?: number; link?: string; every?: number; lastAt?: number; finished?: boolean };
  /** The series the book is a volume of, as its source said (a title's own numbering is read otherwise). */
  series?: { name: string; index?: number; source?: string; shelf?: string };
  pdfHighlights?: PdfHighlight[];
  /** Cached per-book override of the visual settings (optional). */
  prefs?: Record<string, unknown>;
}

const DB_NAME = 'kurokawa-reader';
const DB_VERSION = 3;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('books')) {
        const books = db.createObjectStore('books', { keyPath: 'id' });
        books.createIndex('addedAt', 'addedAt');
        books.createIndex('lastOpenedAt', 'lastOpenedAt');
      }
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files');
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      // Each book's text, read once for searching across the library.
      if (!db.objectStoreNames.contains('texts')) db.createObjectStore('texts');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = fn(t.objectStore(store));
        let result: T;
        if (req) req.onsuccess = () => (result = req.result);
        t.oncomplete = () => resolve(result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      }),
  );
}

/** Get, change, put in one readwrite transaction (out-of-line keys when `outKey`; `file`: put in 'files' with it). */
function rmw<T>(store: string, key: string, fn: (cur: T | undefined) => T | undefined, outKey = false, file?: Blob): Promise<T | undefined> {
  return openDb().then((d) => new Promise<T | undefined>((resolve, reject) => {
    const t = d.transaction(file ? [store, 'files'] : store, 'readwrite'); const s = t.objectStore(store);
    let out: T | undefined; let failed: unknown;
    const g = s.get(key);
    g.onsuccess = () => {
      try { out = fn(g.result as T | undefined); } catch (e) { failed = e; t.abort(); return; }
      if (out === undefined) { if (outKey) s.delete(key); } else if (outKey) s.put(out, key); else s.put(out);
      if (file && out) t.objectStore('files').put(file, key);
    };
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(failed ?? t.error);
    t.onabort = () => reject(failed ?? t.error);
  }));
}

// Small cache so re-opening a linked book, or re-rendering it, does not re-read it from storage.
const linkedCache = new Map<string, { size: number; blob: Blob }>();
async function readLinked(src: FileSource, name: string, mime?: string): Promise<Blob | undefined> {
  const key = src.uri ?? src.path ?? '';
  const hit = linkedCache.get(key); if (hit) return hit.blob;
  let blob: Blob | undefined;
  const cap = (window as unknown as { Capacitor?: { Plugins?: { Kurokawa?: { readDocument?(o: { uri: string; tree?: string }): Promise<{ data: string }> } } } }).Capacitor;
  const desk = (window as unknown as { kurokawaDesktop?: { readFile?(p: string): Promise<ArrayBuffer | Uint8Array> } }).kurokawaDesktop;
  try {
    const conv = (window as unknown as { Capacitor?: { convertFileSrc?(u: string): string } }).Capacitor?.convertFileSrc;
    if (src.uri && conv) {
      // The WebView reads the file straight from storage (no base64 round trip through the bridge).
      try { const r = await fetch(conv(src.uri)); if (r.ok) blob = new File([await r.blob()], name, { type: mime }); } catch { /* fall back below */ }
    }
    if (!blob && src.uri && cap?.Plugins?.Kurokawa?.readDocument) {
      const { data } = await cap.Plugins.Kurokawa.readDocument({ uri: src.uri, tree: src.tree });
      const bin = atob(data); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      blob = new File([bytes], name, { type: mime });
    } else if (src.path && desk?.readFile) {
      blob = new File([await desk.readFile(src.path) as ArrayBuffer], name, { type: mime });
    }
  } catch { blob = undefined; }
  if (blob) { linkedCache.set(key, { size: blob.size, blob }); while (linkedCache.size > 3) linkedCache.delete(linkedCache.keys().next().value!); }
  return blob;
}

// Every book's record, kept after the first read: the library, the sources, the history ask for all of them
// often (a thousand books with their notes take a few hundred milliseconds to read). Each write goes through
// here and keeps it current; another tab of the web app writing tells this one to read again.
let booksCache: Map<string, Book> | null = null;
const dbChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('kr-db') : null;
if (dbChannel) dbChannel.onmessage = () => { booksCache = null; try { window.dispatchEvent(new Event('kr:books')); } catch { /* no window */ } };
const told = () => { try { dbChannel?.postMessage('books'); } catch { /* one tab only */ } try { window.dispatchEvent(new Event('kr:books')); } catch { /* no window (a worker) */ } };

export const db = {
  /** Every book (each a copy of its record's fields: changing one does not change what is kept until saved). */
  async allBooks(): Promise<Book[]> {
    if (!booksCache) { const all = await tx<Book[]>('books', 'readonly', (s) => s.getAll()); booksCache = new Map(all.map((b) => [b.id, b])); }
    return [...booksCache.values()].map((b) => ({ ...b }));
  },
  async getBook(id: string): Promise<Book | undefined> {
    return tx<Book | undefined>('books', 'readonly', (s) => s.get(id));
  },
  async putBook(book: Book): Promise<void> {
    await tx('books', 'readwrite', (s) => s.put(book));
    booksCache?.set(book.id, { ...book }); told();
  },
  /** Read, change and write a book in ONE transaction (two changes made at once — a position saved while a
   *  bookmark is added — both kept; read and written apart, the later write lost the other's change). The patch
   *  must be synchronous: a transaction ends at the first await. `file`: the book's file, replaced in the same
   *  transaction — both are kept, or neither (a patch that throws). */
  async updateBook(id: string, patch: (b: Book) => void, file?: Blob): Promise<Book | undefined> {
    const b = await rmw<Book>('books', id, (cur) => { if (cur) patch(cur); return cur; }, false, file);
    if (b) { booksCache?.set(b.id, { ...b }); told(); }
    return b;
  },
  async deleteBook(id: string): Promise<void> {
    await tx('books', 'readwrite', (s) => s.delete(id));
    booksCache?.delete(id); told();
    await tx('files', 'readwrite', (s) => s.delete(id));
    await tx('texts', 'readwrite', (s) => s.delete(id)).catch(() => undefined);
    await tx('texts', 'readwrite', (s) => s.delete(`${id}:toc`)).catch(() => undefined);   // (src/booksearch.ts storeHeadings)
  },
  /** A book's searchable text (its pages or chapters), keyed by the book and the file it was read from. */
  async getText(id: string): Promise<{ key: string; units: TextUnit[] } | undefined> {
    return tx<{ key: string; units: TextUnit[] } | undefined>('texts', 'readonly', (s) => s.get(id)).catch(() => undefined);
  },
  async putText(id: string, value: { key: string; units: TextUnit[] }): Promise<void> {
    await tx('texts', 'readwrite', (s) => s.put(value, id)).catch(() => undefined);
  },
  async putFile(id: string, blob: Blob): Promise<void> {
    await tx('files', 'readwrite', (s) => s.put(blob, id));
  },
  async getFile(id: string): Promise<Blob | undefined> {
    const stored = await tx<Blob | undefined>('files', 'readonly', (s) => s.get(id));
    if (stored) return stored;
    // Linked books are read from where they live, through the platform bridge.
    const book = await this.getBook(id);
    if (!book?.source) return undefined;
    return readLinked(book.source, book.fileName, book.mime);
  },
  /** (A linked file asked for anew: not the copy kept for re-opening it.) */
  forgetLinked(src: FileSource): void { linkedCache.delete(src.uri ?? src.path ?? ''); },
  async deleteFile(id: string): Promise<void> {
    await tx('files', 'readwrite', (s) => s.delete(id));
  },
  async getMeta<T>(key: string): Promise<T | undefined> {
    return tx<T | undefined>('meta', 'readonly', (s) => s.get(key));
  },
  async setMeta<T>(key: string, value: T): Promise<void> {
    await tx('meta', 'readwrite', (s) => s.put(value, key));
  },
  /** A meta value read, changed and written in one transaction (lists and counters kept there: two changes at
   *  once both kept). `fn` is synchronous and returns the new value (undefined: deleted). */
  async updateMeta<T>(key: string, fn: (cur: T | undefined) => T | undefined): Promise<T | undefined> {
    return rmw<T>('meta', key, fn, true);
  },
  /** Every meta key (for clean-ups that find what belongs to no book). */
  async metaKeys(): Promise<string[]> {
    return (await tx<IDBValidKey[]>('meta', 'readonly', (s) => s.getAllKeys())).map(String);
  },
  async deleteMeta(key: string): Promise<void> {
    await tx('meta', 'readwrite', (s) => s.delete(key)).catch(() => undefined);
  },
  async clearAll(): Promise<void> {
    await tx('books', 'readwrite', (s) => s.clear());
    booksCache = null; told();
    await tx('files', 'readwrite', (s) => s.clear());
    await tx('texts', 'readwrite', (s) => s.clear()).catch(() => undefined);
  },
};

/** A time for a change that replaces one stamped `prev`: now, or just after `prev` when that is later (a stamp
 *  that came from a device whose clock runs ahead) — so a change made after seeing another always wins over it. */
export function stampAfter(prev?: number): number {
  return Math.max(Date.now(), (prev ?? 0) + 1);
}

export function uid(): string {
  return (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/-/g, '').slice(0, 20);
}

/** Whether the chapter at this contents index is read: marked so by hand, else before where the reading stands
 *  (or within the chapters marked read up to an index). */
export function chapterRead(book: Book, i: number): boolean {
  const m = book.chapterMarks?.[String(i)];
  return m !== undefined ? m === 1 : i < (book.progress?.toc ?? 0) || i <= (book.readToc ?? -1);
}
