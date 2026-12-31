// Library operations: importing files, listing, deleting, progress.
import { db, uid, stampAfter, type Book, type FileSource, type Folder, type Format } from './db';
import { forgetBookSettings, getSettings } from './settings';

/** A File that knows where it came from, so it can be linked instead of copied; the name and size it was handed over
 *  with, when it was renamed since; and the format to take it as when its bytes do not say (src/formats formatOf). */
export type SourcedFile = File & { krSource?: FileSource; krArrived?: { name: string; size: number }; krFormat?: Format };

/** `onEach`: each file added, or not and why; `onTold`: one not added that has told why itself (its words, none for a cancel). */
export async function importFiles(files: FileList | File[], onEach?: (book: Book | null, file: File, error?: unknown) => void, onTold?: (said?: string) => void): Promise<Book[]> {
  const out: Book[] = [];
  const queue = Array.from(files);
  const worker = async () => { while (queue.length) await importOne(queue.shift()!); };
  // A few files at a time: metadata extraction (cover rendering, zip parsing) overlaps with storage writes.
  await Promise.all(Array.from({ length: Math.min(3, queue.length) }, worker));
  return out;

  async function importOne(picked: File): Promise<void> {
    let file = picked;
    try {
      const { readMeta, formatOf } = await import('./formats');
      const format = await formatOf(file);
      // A comic in a RAR, 7z or tar (or a protected zip), by its content whatever its name: made once into a CBZ, which is what
      // is kept (the file picked is never touched); every other archive goes the way it did.
      let madeFrom: string | undefined;
      if (format === 'cbz') {
        const a = await import('./comic/archives');
        const kind = await a.needsLibarchive(file, file.name);
        if (kind) { const { prepareComic } = await import('./comic/prepare'); const p = await prepareComic(file, kind); file = p.file; madeFrom = p.madeFrom; }
        else if (/\.(cbr|rar|cb7|7z|cbt|tar|tgz|txz|tbz2?|tar\.(gz|xz|bz2))$/i.test(file.name) && !(await a.sniffArchive(file, file.name))) throw new Error((await import('./i18n')).t('notAnArchive'));
      }
      const meta = await readMeta(file, file.name, format);
      const came = (picked as SourcedFile).krArrived ?? picked;
      const book: Book = {
        id: uid(),
        title: meta.title,
        author: meta.author,
        language: meta.language,
        format,
        fileName: file.name,
        mime: file.type || undefined,
        size: file.size,
        addedAt: Date.now(),
        cover: await shrinkCover(meta.cover),
        pageCount: meta.pageCount,
        series: meta.series,
        // (A comic told to read the other way than comics open in, page by page: kept as its own mode — 1 left to right, 2 right to left.)
        prefs: meta.rtl !== undefined && getSettings().comicMode === (meta.rtl ? 1 : 2) ? { comicMode: meta.rtl ? 2 : 1 } : undefined,
        madeFrom,
        ...(came.name !== file.name || came.size !== file.size ? { arrived: { name: came.name, size: came.size } } : {}),
        bookmarks: [],
        highlights: [],
      };
      const src = madeFrom ? undefined : (file as SourcedFile).krSource;
      if (src) book.source = src; else await db.putFile(book.id, file);
      await db.putBook(book);
      out.push(book);
      onEach?.(book, file);
    } catch (err) {
      // (An archive that could not be made a comic has told why itself — see src/comic/prepare.ts.)
      const e = err as { handled?: boolean; said?: string } | null;
      if (e?.handled) onTold?.(e.said); else onEach?.(null, picked, err);
    }
  }
}

/** Share a book's file (one at a time through the system sheet; the first when several are picked on platforms that take one). */
export async function shareBooks(ids: string[]): Promise<void> {
  const { shareFile } = await import('./ui/share');
  for (const id of ids) {
    const book = await db.getBook(id); if (!book) continue;
    const file = await db.getFile(id);
    if (!file) { (await import('./relink')).missingFile(book); continue; }
    await shareFile(file, book.fileName || `${book.title}.${book.format}`, book.title);
  }
}

export async function listBooks(): Promise<Book[]> {
  return db.allBooks();
}

/** Every meta key a book's own data is kept under, as `<kind>:<book id>` (translations, the whole-book mark, the
 *  translator kept on, names scanned for, PDF crop boxes, Anki progress, audiobook place and chapters). A new
 *  kind of per-book data is added HERE, so deleting a book takes it and the clean-up below finds it. */
export const BOOK_META = ['tr', 'trs', 'trLangs', 'trWhole', 'trKeep', 'trGather', 'trAuto', 'glossScan', 'crop', 'anki', 'audio', 'audioch'] as const;

export async function removeBooks(ids: string[]): Promise<void> {
  for (const id of ids) await db.deleteBook(id);
  await forgetBookData(ids);
  // (Unpinned wherever they were pinned: src/pinedit.ts.)
  await (await import('./pinedit')).forgetGone({ books: ids });
}
/** All a book keeps besides its record, file and text (db.deleteBook): its meta, its own settings, its glossary
 *  terms, folder links and destination, its text rules, its place in the reading queue. (Keys matched whole —
 *  `tr:12` is not `tr:123` — and a glossary folder's or every book's terms kept: other books use them.) */
export async function forgetBookData(ids: string[]): Promise<void> {
  if (!ids.length) return;
  for (const id of ids) for (const k of BOOK_META) await db.deleteMeta(`${k}:${id}`);
  forgetBookSettings(ids);
  const [g, r, q] = await Promise.all([import('./glossary'), import('./textrules'), import('./ui/queue')]);
  g.forgetBooks(ids); r.forgetBooks(ids);
  const gone = new Set(ids); const queue = q.getQueue(); if (queue.some((x) => gone.has(x))) q.setQueue(queue.filter((x) => !gone.has(x)));
}
/** Once: what deletions made before this clean-up existed left behind (a book's meta and own settings, for books no longer here).
 *  Only keys certainly a book's; glossary terms and text rules the reader wrote are left alone. */
export async function cleanOrphans(): Promise<number> {
  const have = new Set((await db.allBooks()).map((b) => b.id)); let n = 0;
  const kinds = new Set<string>(BOOK_META);
  for (const key of await db.metaKeys()) {
    const i = key.indexOf(':'); if (i < 1 || !kinds.has(key.slice(0, i))) continue;
    const id = key.slice(i + 1); if (id && !have.has(id)) { await db.deleteMeta(key); n++; }
  }
  const dead: string[] = [];
  try { for (const k of ['kr.bookVisual', 'kr.glossaryLinks', 'kr.glossaryDest']) for (const id of Object.keys(JSON.parse(localStorage.getItem(k) ?? '{}') as object)) if (id !== '*' && !have.has(id)) dead.push(id); } catch { /* unreadable: left */ }
  if (dead.length) { forgetBookSettings(dead); (await import('./glossary')).forgetBooks(dead); n += dead.length; }
  return n;
}
export async function cleanOrphansOnce(): Promise<void> {
  try { if (localStorage.getItem('kr.orphansCleaned')) return; await cleanOrphans(); localStorage.setItem('kr.orphansCleaned', '1'); } catch { /* next start */ }
}

/* ---------- folders (each move timed, each deletion marked: sync takes the later, and brings nothing back) ---------- */
/** Books put in a folder, or taken out of any (`null`). */
export async function moveToFolder(ids: string[], folderId: string | null): Promise<void> {
  for (const id of ids) await db.updateBook(id, (b) => { if (folderId) b.folderId = folderId; else delete b.folderId; b.folderAt = stampAfter(b.folderAt); });
}
/** A folder deleted (its books in none); returns the folders left. */
export async function deleteFolder(id: string): Promise<Folder[]> {
  let name = '';
  const left = (await db.updateMeta<Folder[]>('folders', (cur) => { name = cur?.find((f) => f.id === id)?.name ?? ''; return (cur ?? []).filter((f) => f.id !== id); })) ?? [];
  if (name) await (await import('./sync')).markDeleted(`folder:${name}`);
  await moveToFolder((await db.allBooks()).filter((b) => b.folderId === id).map((b) => b.id), null);
  // (Its pins, and its own pin wherever it was pinned: src/pinedit.ts.)
  await (await import('./pinedit')).forgetGone({ folder: id });
  return left;
}
/** A folder renamed (on another device: the old name goes, the new one comes with its books); returns the folders. */
export async function renameFolder(id: string, name: string): Promise<Folder[]> {
  let old = '';
  const out = (await db.updateMeta<Folder[]>('folders', (cur) => (cur ?? []).map((f) => (f.id === id ? (old = f.name, { ...f, name, createdAt: Date.now() }) : f)))) ?? [];
  if (old && old !== name) {
    await (await import('./sync')).markDeleted(`folder:${old}`);
    // (Stamped after the old name's deletion: on the other device they go to the new name, not to none.)
    await moveToFolder((await db.allBooks()).filter((b) => b.folderId === id).map((b) => b.id), id);
  }
  return out;
}

export async function touchBook(id: string): Promise<void> {
  // (Opening a novel is seeing its new chapters: the mark on it goes.)
  // (Incognito: the book is not put in the history.)
  const quiet = getSettings().incognito;
  await db.updateBook(id, (b) => { if (!quiet) b.lastOpenedAt = Date.now(); if (b.remote?.newChapters) b.remote.newChapters = 0; });
}

let coverUrls = new Map<string, string>();
export function coverUrl(book: Book): string | null {
  if (!book.cover) return null;
  let u = coverUrls.get(book.id);
  if (!u) { u = URL.createObjectURL(book.cover); coverUrls.set(book.id, u); }
  return u;
}
export function forgetCover(id: string): void {
  const u = coverUrls.get(id);
  if (u) { URL.revokeObjectURL(u); coverUrls.delete(id); }
}

/** Covers are shown at card size; a 3000-px publisher cover is wasted storage. */
export async function shrinkCover(cover?: Blob): Promise<Blob | undefined> {
  if (!cover || cover.size < 150_000) return cover;
  try {
    const bmp = await createImageBitmap(cover);
    const scale = Math.min(1, 720 / Math.max(bmp.width, bmp.height));
    if (scale === 1 && cover.size < 400_000) return cover;
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * scale)); c.height = Math.max(1, Math.round(bmp.height * scale));
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    const out = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', 0.84));
    return out && out.size < cover.size ? out : cover;
  } catch { return cover; }
}
