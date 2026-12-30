// «Which book of the library is this file?» — asked when a file comes from outside (another app, a computer's double
// click, the web app's launch: src/incoming.ts) and when files are picked, dropped or scanned (addFiles below). A book
// is known by the name and size it was handed over with; or, its copy downloaded again («book (1).pdf», «book -
// Copy.pdf»), by the bare name, an equal size and equal first and last 64 KB. A known book whose linked file is gone is
// given the file in hand, notes and place kept. Not inside importFiles: its other callers change the book it returns.
import { db, stampAfter, type Book, type FileSource } from './db';
import { countBooks, iso, signed, t, whyFailed } from './i18n';
import { confirmSheet, hideToast, toast } from './ui/dom';
import { importFiles, type SourcedFile } from './library';
import { getSettings } from './settings';
import { nativePlatform, readContentUri } from './native';
import { navigate } from './router';
import { SUPPORTED_ACCEPT } from './formats/detect';

/** A file as it is known before it is read: its name, its size (0 or less: not told), its address on the device. */
export interface Known { name: string; size: number; at?: string }

const AGAIN = /(?: ?\(\d{1,3}\)| - (?:copy|نسخة|コピー|복사본|副本|复制))+$/i;
/** A file's name without what a second copy adds to it — before the extension, or after it. */
export function bareName(name: string): string {
  const n = name.replace(AGAIN, ''); const dot = n.lastIndexOf('.');
  return (dot > 0 ? n.slice(0, dot).replace(AGAIN, '') + n.slice(dot) : n).toLowerCase();
}

const END = 65536;
async function sameEnds(a: Blob, b: Blob): Promise<boolean> {
  if (a.size !== b.size) return false;
  for (const from of [0, Math.max(0, a.size - END)]) {
    const [x, y] = await Promise.all([a, b].map(async (f) => new Uint8Array(await f.slice(from, from + END).arrayBuffer())));
    if (x.length !== y.length || x.some((v, i) => v !== y[i])) return false;
  }
  return true;
}

type Plug = { docInfo?(o: { uri: string }): Promise<{ size: number }>; pickDocuments?(): Promise<{ files: { uri: string; name: string; size: number; mime?: string }[] }> };
const plug = (): Plug | undefined => (window as unknown as { Capacitor?: { Plugins?: { Kurokawa?: Plug } } }).Capacitor?.Plugins?.Kurokawa;
/** Whether a book's file is still there: a copy in the app always; a linked one when its address answers. */
export async function fileThere(b: Book): Promise<boolean> {
  const s = b.source; if (!s) return true;
  const desk = window.kurokawaDesktop as { fileSize?(p: string): Promise<number> } | undefined;
  if (s.path && desk?.fileSize) return (await desk.fileSize(s.path).catch(() => -1)) >= 0;
  // (A provider may not tell a size of a document that is there: then it is read.)
  if (s.uri && plug()?.docInfo && ((await plug()!.docInfo!({ uri: s.uri }).catch(() => null))?.size ?? -1) > 0) return true;
  db.forgetLinked(s);
  return !!(await db.getFile(b.id).catch(() => undefined));
}

/** The library as it is now, to be asked for the book a file is (`bytes`: the file read, for the second way of knowing). */
export async function knownBooks(): Promise<(f: Known, bytes?: Blob) => Promise<Book | undefined>> {
  // (A book just deleted, held for «Undo», is not one to open or to keep a file out for.)
  const held = (await import('./ui/deletebooks')).heldBooks();
  // (Copies an older version made of one file: the one read last.)
  const all = (await db.allBooks()).filter((b) => !held.has(b.id)).sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0));
  return async (f, bytes) => {
    // (The same address: the same file, unless another app gives one address to each file it shares.)
    const here = f.at && all.find((b) => b.source && (b.source.path ?? b.source.uri) === f.at && (!f.name || b.fileName === f.name || b.arrived?.name === f.name || b.size === f.size));
    if (here) return here;
    if (!(f.size > 0)) return undefined;
    const sure = all.find((b) => (b.fileName === f.name && b.size === f.size) || (b.arrived?.name === f.name && b.arrived.size === f.size));
    if (sure || !bytes) return sure;
    const bare = bareName(f.name);
    for (const b of all) {
      if (b.size !== f.size || bareName(b.fileName) !== bare) continue;
      const own = await db.getFile(b.id).catch(() => undefined);
      // (Its file gone: nothing to compare — taken for the same one when one of the two is the plain name.)
      if (own ? await sameEnds(own, bytes) : [b.fileName, f.name].some((n) => n.toLowerCase() === bare)) return b;
    }
    return undefined;
  };
}

/** A book given this file in place of the one it lost: linked to `src`, or the file kept in the app. */
export async function giveFile(b: Book, file: Blob | undefined, src?: FileSource): Promise<void> {
  if (!src && !file) return;
  await db.updateBook(b.id, (x) => { if (src) x.source = src; else delete x.source; if (file) x.size = file.size; }, src ? undefined : file);
}

/** One closing word: how many were added, how many were there already (with «Add anyway» for `again`), the failures by name. */
export function closingWord(added: number, had: number, failed: string[], again?: () => void, also = ''): void {
  const says = [also, added ? t('imported', { n: countBooks(added) }) : '', had ? t('hadAlready', { n: countBooks(had) }) : '', ...failed.slice(0, 3), failed.length > 3 ? signed(failed.length - 3) : ''].filter(Boolean).join('\n');
  const ms = failed.length ? 5000 + 2000 * Math.min(3, failed.length) : had ? 6500 : undefined;
  if (says) toast(says, failed.length ? 'error' : 'info', again ? { ms, action: { label: t('addAnyway'), run: again } } : ms);
}
export const failedWord = (name: string, err: unknown): string => t('importFailed', { name: iso(name), error: whyFailed(err) });

/** Files picked, dropped or found by a scan, into the library: those it already has left out — a dead link mended with
 *  the file —, the rest added (to `folder`), and one word at the end. Never opens a book. */
export async function addFiles(files: SourcedFile[], o: { folder?: string | null; unread?: string[]; anyway?: boolean } = {}): Promise<void> {
  const adding = t('importing', { n: countBooks(files.length) });
  toast(adding, 'info', 60000);
  const failed = [...o.unread ?? []]; const had: SourcedFile[] = []; let mended = 0; let fresh: SourcedFile[] = files;
  if (!o.anyway) {
    fresh = [];
    const find = await knownBooks(); const { booksInZip } = await import('./incoming');
    for (const f of files) {
      const b = await find({ name: f.name, size: f.size, at: f.krSource?.path ?? f.krSource?.uri }, f).catch(() => undefined);
      if (!b) { const inside = await booksInZip(f); if (inside) fresh.push(...inside); else fresh.push(f); }
      else if (await fileThere(b)) had.push(f);
      else { await giveFile(b, f, f.krSource); mended++; }
    }
  }
  let ok = 0; const filed: Promise<unknown>[] = [];
  await importFiles(fresh, (book, file, err) => {
    if (book) { ok++; if (o.folder) filed.push(db.updateBook(book.id, (b) => { b.folderId = o.folder!; b.folderAt = stampAfter(b.folderAt); })); }
    else failed.push(failedWord(file.name, err));
  }, (said) => { if (said && files.length + (o.unread?.length ?? 0) > 1) failed.push(said); });
  await Promise.all(filed);
  // (Its own word only: an archive without pictures, or one cancelled, has said so itself — src/comic/prepare.ts. Among
  // several files the closing word takes that off the screen, so it is said again there.)
  hideToast(adding);
  closingWord(ok, had.length + mended, failed, had.length ? () => void addFiles(had, { folder: o.folder, anyway: true }) : undefined);
}

/** Android: files chosen in the system's picker, linked where the settings say so. undefined: no such picker here (the
 *  page's own file field is used); null: nothing chosen. */
export async function pickLinked(saying = false): Promise<{ files: SourcedFile[]; unread: string[] } | null | undefined> {
  const k = plug();
  if (nativePlatform() !== 'android' || !k?.pickDocuments) return undefined;
  const picked = (await k.pickDocuments().catch(() => ({ files: [] }))).files;
  if (!picked.length) return null;
  const link = getSettings().importMode === 'link';
  const files: SourcedFile[] = []; const unread: string[] = [];
  const reading = t('importing', { n: countBooks(picked.length) });
  if (saying) toast(reading, 'info', 60000);
  for (const f of picked) {
    try {
      const file = await readContentUri(f.uri, f.name || 'document', f.mime || '') as SourcedFile;
      if (link) file.krSource = { uri: f.uri };
      files.push(file);
    } catch (err) { unread.push(failedWord(f.name, err)); }
  }
  hideToast(reading);
  return { files, unread };
}

/** A book's file is no longer where it was: said, with «Choose the file» — the one chosen becomes the book's, and it
 *  opens (`then`), its notes and place as they were. */
export function missingFile(b: Book, then?: () => void): void {
  toast(t('linkedFileMissing', { title: b.title }), 'error', { ms: 10000, action: { label: t('findFile'), run: () => void findFileFor(b, then) } });
}
export async function findFileFor(b: Book, then: () => void = () => navigate(`/read/${b.id}`)): Promise<void> {
  try {
    const picked = await pickLinked();
    const file = picked === undefined ? await askFile() : picked?.files[0];
    if (picked?.unread.length && !file) { toast(picked.unread[0], 'error', 5000); return; }
    if (!file) return;
    const { sniffFormat } = await import('./formats');
    if (await sniffFormat(file, file.name) !== b.format) { toast(t('otherKind', { title: b.title }), 'error', 5000); return; }
    if (file.size !== b.size && !await confirmSheet({ title: t('findFile'), lines: [t('otherFile', { title: b.title })], ok: t('useIt'), plain: true })) return;
    await giveFile(b, file, file.krSource);
    then();
  } catch (err) { toast(whyFailed(err), 'error', 5000); }
}
function askFile(): Promise<SourcedFile | undefined> {
  return new Promise((res) => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = SUPPORTED_ACCEPT; i.hidden = true; i.className = 'find-file';
    i.addEventListener('change', () => { i.remove(); res(i.files?.[0]); }); i.addEventListener('cancel', () => { i.remove(); res(undefined); });
    document.body.append(i); i.click();
  });
}
