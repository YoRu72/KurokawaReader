// Starter books bundled with the app (public domain): Maqāmāt al-Ḥarīrī from
// the user's Shamela library, and Alice's Adventures in Wonderland (Standard
// Ebooks). They are precached by the service worker, so this works offline.
import { forgetCover, importFiles } from './library';
import { db, type Book, type Bookmark, type Locator } from './db';

export const SAMPLES = [
  { path: 'samples/maqamat-al-hariri.epub', name: 'maqamat-al-hariri.epub' },
  { path: 'samples/alice-in-wonderland.epub', name: 'alice-in-wonderland.epub' },
];

/** Where a sample the app does not carry is fetched from: the web app's own copy (the apps leave Alice out —
 *  4 MB of engravings — and fetch it when asked). */
import { WEB_APP_URL } from './repo';
const WEB_SAMPLES = WEB_APP_URL;

export async function importSamples(): Promise<Book[]> {
  const files: File[] = [];
  let lastError: unknown = null;
  for (const s of SAMPLES) {
    try {
      // (Only a real EPUB counts: the desktop app answers a file it lacks with its own page, and says "OK".)
      const epub = async (url: string) => { const r = await fetch(url).catch(() => null); if (!r?.ok) return null; const b = await r.blob(); const head = new Uint8Array(await b.slice(0, 2).arrayBuffer()); return head[0] === 0x50 && head[1] === 0x4b ? b : null; };
      const blob = (await epub(s.path)) ?? (await epub(WEB_SAMPLES + s.path));
      if (!blob) throw new Error(`${s.name}: not available`);
      files.push(new File([blob], s.name, { type: 'application/epub+zip' }));
    } catch (e) { lastError = e; }
  }
  // (Offline, the one the app carries comes in alone.)
  if (!files.length) throw lastError ?? new Error('samples');
  return importFiles(files);
}

/** Maqāmāt al-Ḥarīrī as the app shipped it before its text was put right (a maqama's end stood at the head of the next
 *  one's chapter; passages were said twice): known by its name and exact size, so no file of the reader's own. */
const WERE = [327459, 315169, 462203].map((size) => `${SAMPLES[0].name}:${size}`);
const keyOf = (b: { fileName: string; size: number }) => `${b.fileName}:${b.size}`;
const wasMaqamat = (b: Book) => WERE.includes(keyOf(b)) && !b.source;
/** Such copies in the library given the file the app carries now. */
export async function renewSamples(): Promise<void> {
  for (const b of await db.allBooks()) await renewed(b);
}
const under = new Map<string, Promise<Book>>();
/** `b` with the file the app carries now, when it is such a copy (else, or when it cannot be had now, as it is). */
export function renewed(b: Book): Promise<Book> {
  if (!wasMaqamat(b)) return Promise.resolve(b);
  let p = under.get(b.id);
  if (!p) under.set(b.id, p = renew(b).catch(async () => (await db.getBook(b.id)) ?? b).finally(() => under.delete(b.id)));
  return p;
}
async function carried(): Promise<Blob> {
  const r = await fetch(SAMPLES[0].path, { signal: AbortSignal.timeout?.(6000) }); if (!r.ok) throw new Error(`${r.status}`);
  return r.blob();
}
async function renew(b: Book): Promise<Book> {
  const file = await carried(); const was = await db.getFile(b.id);
  if (!was || wasMaqamat({ ...b, size: file.size })) return b;
  const [old, now] = [await laidOut(was), await laidOut(file)]; if (!now.blocks.length) return b;
  // A place moved to the same words: a heading to the same heading; elsewhere the words read, or the next ones that are
  // in the book still, looked for near where they were.
  const move = (loc: Locator): Locator => {
    const o = old.blocks[loc.block ?? -1]; if (!o || loc.anchor) return loc;
    let i = o.head ? now.blocks.findIndex((n) => n.head === o.head && n.chapter === o.chapter) : -1, offset = loc.offset ?? 0;
    if (i < 0) {
      let to = -1;
      for (let p = Math.max(0, Math.min(Math.floor(o.at + offset * o.len), old.text.length - 48)); to < 0 && p < old.text.length; p += 24) {
        const words = old.text.slice(p, p + 48);
        for (let k = now.text.indexOf(words); k >= 0; k = now.text.indexOf(words, k + 1)) if (Math.abs(k - p) < Math.min(20000, to < 0 ? Infinity : Math.abs(to - p))) to = k;
      }
      if (to < 0) return loc;
      while (i + 1 < now.blocks.length && now.blocks[i + 1].at <= to) i++;
      offset = Math.min(1, (to - now.blocks[i].at) / (now.blocks[i].len || 1));
    }
    const chapter = now.blocks[i].chapter;
    return { ...loc, block: i, offset, chapter, ...(loc.toc ? { toc: Math.max(0, loc.toc + chapter - o.chapter) } : {}) };
  };
  const { cover } = await (await import('./formats')).readMeta(file, b.fileName, 'epub');
  const got = await db.updateBook(b.id, (x) => {
    if (!wasMaqamat(x)) throw new Error('renewed');   // (by another window meanwhile: its places are moved already)
    x.size = file.size;
    // (Only the first copies' own cover, known by its size: a backup brings a reader's back without saying it is one.)
    if (x.coverOrig !== undefined) x.coverOrig = cover; else if (!x.cover || x.cover.size === 70275) x.cover = cover;
    if (x.progress) x.progress = move(x.progress);
    for (const m of x.bookmarks ?? []) m.locator = move(m.locator);
    if (x.stats) { delete x.stats.bookWords; delete x.stats.bookChars; }
  }, file);
  forgetCover(b.id);
  return got ?? b;
}
/** What was kept with such a copy — in a backup, by another device; `key`: its name and size — for the library's copy that
 *  has the text as it is now, if there is one: its places at the headings they stood under (the contents have the same
 *  entries; the blocks were counted otherwise). */
export async function keptBefore<T extends { progress?: Locator; bookmarks?: Bookmark[] }>(key: string, kept: T): Promise<{ book: Book; kept: T } | null> {
  const file = WERE.includes(key) ? await carried().catch(() => null) : null;
  const book = file && (await db.allBooks()).find((b) => b.fileName === SAMPLES[0].name && b.size === file.size && !b.source); if (!book) return null;
  const { blocks } = await laidOut(file); const heads = blocks.flatMap((x, i) => (x.entry ? [i] : []));
  const at = (l: Locator): Locator => { const toc = heads[l.toc ?? 0] === undefined ? 0 : l.toc ?? 0; return { bookId: book.id, block: heads[toc], offset: 0, chapter: blocks[heads[toc]].chapter, toc, pct: l.pct }; };
  return { book, kept: { ...kept, progress: kept.progress && at(kept.progress), bookmarks: kept.bookmarks?.map((m) => ({ ...m, locator: at(m.locator) })) } };
}
/** A copy's letters — its headings apart: they stood in the middle of the text —, and among them its blocks as the reader
 *  counts places (views/reader.ts blocksIn); `entry`: a heading of the contents'. */
async function laidOut(file: Blob): Promise<{ text: string; blocks: { at: number; len: number; chapter: number; head: string; entry: boolean }[] }> {
  const zip = await (await import('jszip')).default.loadAsync(file); const blocks = []; let text = '';
  for (let chapter = 0; ; chapter++) {
    const f = zip.file(`OEBPS/ch${String(chapter).padStart(2, '0')}.xhtml`); if (!f) return { text, blocks };
    for (const el of new DOMParser().parseFromString(await f.async('text'), 'application/xhtml+xml').querySelectorAll('p, h2, h3, div.verse')) {
      const letters = (el.textContent ?? '').replace(/[^\p{L}\p{N}]+/gu, ''), head = /^h/.test(el.localName) ? letters : '';
      if (el.localName !== 'div') blocks.push({ at: text.length, len: head ? 0 : letters.length, chapter, head, entry: !!head && !!el.id });
      if (!head) text += letters;
    }
  }
}
