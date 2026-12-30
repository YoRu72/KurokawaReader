// Searching many books at once. Each book is read once into its units — a PDF's pages (in reading order, as the
// reader's text layer has them), a flowing book's chapters — and kept on the device, so later searches are
// quick; the units are then searched with the same normalisation as the in-book search (Arabic harakat,
// tatweel and letter variants, vertical and full-width forms, case), or exactly, as chosen.
import { db, type Book, type TextUnit } from './db';
import { cmapsUrl } from './slim';
import { normalizeForSearch, searchFormOf, wordsAround, type TocItem } from './formats/types';
import { flowHandlerFor } from './formats';
import { compile, flat, type Place, type Way } from './textmatch';

export type Unit = TextUnit;
export type Mode = 'phrase' | 'all' | 'any';
export type Options = { mode: Mode; wholeWord: boolean; exact: boolean };
export type Hit = Place & { unit: number; label: string; page?: string };
export type BookResult = { book: Book; hits: Hit[]; total: number; error?: 'protected' | 'unreadable' };

/** Formats whose text can be searched. */
export const SEARCHABLE: Book['format'][] = ['pdf', 'epub', 'docx', 'odt', 'fb2', 'txt', 'md', 'html', 'mobi', 'xlsx', 'csv', 'pptx', 'webnovel', 'shamela'];
export const searchable = (b: Book) => SEARCHABLE.includes(b.format);

// (The books read most lately stay in memory, up to a budget of letters; the rest are read again from the
// device's store when searched — a whole library's text in memory would sink a phone.)
const memo = new Map<string, { key: string; units: Unit[] }>();
const MEMO_CHARS = 24_000_000;
function remember(book: Book, units: Unit[]): void {
  const id = book.id;
  memo.delete(id); memo.set(id, { key: keyOf(book), units });
  let total = 0; for (const m of memo.values()) for (const x of m.units) total += x.text.length;
  for (const [k, m] of memo) { if (total <= MEMO_CHARS || k === id) break; memo.delete(k); for (const x of m.units) total -= x.text.length; }
}
/** The text in memory — of the file as it is now: a book fetched piece by piece grows, and its text of before is let go. */
const inMemory = (book: Book): Unit[] | null => { const m = memo.get(book.id); return m && m.key === keyOf(book) ? m.units : null; };
// (The version goes up whenever the way text is read changes, so books are read again rather than searched
// in text kept from before. A PDF's pages have not changed since 4: 5 is ruby's readings left out of the others.)
const keyOf = (b: Book) => `v${b.format === 'pdf' ? 4 : 5}:${b.size ?? 0}:${b.fileName ?? ''}`;

/** A book's text units: from the device's store when read before, else read now (and stored). */
export async function unitsOf(book: Book, onPage?: (n: number, total: number) => void): Promise<Unit[] | 'protected' | 'unreadable'> {
  const key = keyOf(book);
  const m = inMemory(book); if (m) { remember(book, m); return m; }
  const stored = await db.getText(book.id);
  if (stored && stored.key === key) { remember(book, stored.units); return stored.units; }
  const file = await db.getFile(book.id);
  if (!file) return 'unreadable';
  let units: Unit[];
  try {
    if (book.format === 'pdf') {
      const r = await pdfUnits(file, onPage);
      if (r === 'protected') return r;
      units = r;
    } else if (book.format === 'webnovel') units = await novelUnits(file);
    else if (book.format === 'shamela') units = await shamelaUnits(file);
    else units = await flowUnits(book, file);
  } catch (err) { console.warn('search: cannot read', book.title, err); return 'unreadable'; }
  remember(book, units);
  void db.putText(book.id, { key, units });
  return units;
}

async function pdfUnits(file: Blob, onPage?: (n: number, total: number) => void): Promise<Unit[] | 'protected'> {
  const { loadPdfjs } = await import('./formats/pdf');
  const { openPdfjs } = await import('./pdfkeys');
  const { pageReadingText } = await import('./pdflayer');
  const pdfjs = await loadPdfjs();
  const RES = new URL('./pdfjs/', import.meta.url).href;
  let o: Awaited<ReturnType<typeof openPdfjs>>;
  // (A protected file opens with the password remembered for it; one never opened here is left out, not asked.)
  try { o = await openPdfjs(pdfjs, new Uint8Array(await file.arrayBuffer()), { cMapUrl: cmapsUrl(RES), cMapPacked: true, standardFontDataUrl: `${RES}standard_fonts/`, wasmUrl: `${RES}wasm/`, isEvalSupported: false }); }
  catch (e) { if (String((e as Error).message) === 'password') return 'protected'; throw e; }
  try {
    const out: Unit[] = [];
    // (A few pages asked of the worker ahead, so it reads them while the one before is laid out here.)
    const N = o.doc.numPages;
    const ask = (n: number) => o.doc.getPage(n).then(async (page) => { const text = await pageReadingText(page); page.cleanup(); return text; });
    const ahead = new Map<number, Promise<string>>();
    for (let n = 1; n <= N; n++) {
      for (let k = n; k <= Math.min(N, n + 3); k++) if (!ahead.has(k)) ahead.set(k, ask(k));
      out.push({ label: String(n), text: await ahead.get(n)! });
      ahead.delete(n);
      onPage?.(n, N);
      if (n % 10 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    return out;
  } finally { o.destroy(); }
}

/** A novel from an extension: its chapters kept on the device, each a unit (one not fetched yet is empty — the
 *  book's place of each chapter kept, so a hit opens the right one). Read from the file, not rendered: a
 *  rendering would fetch the chapters still on the site. */
async function novelUnits(file: Blob): Promise<Unit[]> {
  const info = JSON.parse(await file.text()) as { chapters: { name?: string; path: string }[]; content?: Record<string, { html: string }> };
  const parser = new DOMParser();
  return info.chapters.map((c, i) => {
    const label = (c.name || String(i + 1)).trim();
    const html = info.content?.[c.path]?.html; if (!html) return { label, text: '' };
    const doc = parser.parseFromString(html.replace(/<(p|div|br|h[1-6]|li|blockquote|tr)\b/gi, '\n<$1'), 'text/html');
    doc.querySelectorAll(NOT_TEXT).forEach((x) => x.remove());
    return { label, text: tidy(doc.body.textContent ?? '') };
  });
}

/** What is no part of the text, as the reader's own search has it (views/reader.ts textNodesUnder): readings over the
 *  letters, a note's number, the printed page's mark. */
const NOT_TEXT = 'style, script, rt, rp, .kr-note-badge, .kr-page-mark';
const tidy = (s: string): string => s.replace(/[ \t\u00a0]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
/** The text of a laid out element: blocks on lines of their own, so excerpts do not run paragraphs together. */
function textOf(el: HTMLElement): string {
  el.querySelectorAll(NOT_TEXT).forEach((x) => x.remove());
  el.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, tr, div, br, blockquote, pre').forEach((x) => x.append('\n'));
  // Pieces laid side by side (a verse's two halves, table cells) are words apart too.
  el.querySelectorAll('span, td, th, a, em, b, i').forEach((x) => { const d = getComputedStyle(x).display; if (d !== 'inline' && d !== 'contents' && d !== 'none' || x.matches('.verse > span')) x.append(' '); });
  return tidy(el.textContent ?? '');
}
/** An element off the screen, laid out as the reader lays its books out (verses and tables as they are read). */
function offScreen(): HTMLElement {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-99999px;top:0;width:800px;visibility:hidden';
  host.className = 'kr-content';
  document.body.appendChild(host);
  return host;
}

/** A Shamela book: its chapters as the reader makes them, each with the places its printed pages begin at. (Rendered
 *  without the book's id, which fetches nothing: the pages still on the site are counted, not read.) */
async function shamelaUnits(file: Blob): Promise<Unit[]> {
  const host = offScreen();
  const render = await flowHandlerFor('shamela')!.render(file, { bookId: '', bookTitle: '', publisherStyles: false, id: (s) => `bs-${s}` });
  try {
    host.appendChild(render.element);
    const printed = new Map<string, string>();   // (a page cut among chapters has its mark on the first piece only)
    return Array.from(render.element.querySelectorAll<HTMLElement>(':scope > .kr-chapter')).map((sec, i) => {
      const label = sec.querySelector('h2')?.textContent?.trim() || String(i + 1);
      const parts: string[] = [], pages: [number, string][] = []; let len = 0, away = 0;
      for (const el of Array.from(sec.children) as HTMLElement[]) {
        if (el.classList.contains('pending')) { away++; continue; }
        const n = el.dataset.page, mark = el.querySelector<HTMLElement>('.kr-page-mark')?.dataset.at;
        if (n && mark) printed.set(n, mark);
        const text = textOf(el); if (!text) continue;
        const at = n && printed.get(n); if (at) pages.push([len, at]);
        parts.push(text); len += text.length + 1;
      }
      return { label, text: parts.join('\n'), pages, away };
    });
  } finally { render.dispose(); host.remove(); }
}

async function flowUnits(book: Book, file: Blob): Promise<Unit[]> {
  const handler = flowHandlerFor(book.format);
  if (!handler) throw new Error('unsupported');
  const host = offScreen();
  const render = await handler.render(file, { bookId: book.id, bookTitle: book.title, publisherStyles: false, id: (s) => `bs-${s}` });
  try {
    host.appendChild(render.element);
    const sections = Array.from(render.element.querySelectorAll<HTMLElement>(':scope > .kr-chapter'));
    const parts = sections.length ? sections : [render.element];
    return parts.map((el, i) => {
      const text = textOf(el);
      const label = render.toc.find((tI) => el.querySelector(`#${CSS.escape(tI.anchor)}`) || el.id === tI.anchor)?.label?.trim() || el.querySelector('h1, h2, h3')?.textContent?.trim() || String(i + 1);
      return { label, text };
    });
  } finally { render.dispose(); host.remove(); }
}

// (A unit's search form is kept from one search to the next — a big book's thousands of pages took seconds
// to normalise again for every search — but only the form: the map back to the letters as written is made
// for the units with hits, when they are shown.)
const formCache = new WeakMap<Unit, string>();
const formOf = (u: Unit): string => { let f = formCache.get(u); if (f === undefined) { f = searchFormOf(flat(u.text)); formCache.set(u, f); } return f; };

/** All words: the places of the rarest that have every other one within about two lines of it — a chapter that has them
 *  all, but nowhere near each other, is one result, at the rarest. */
const NEAR = 300;
function together(per: [number, number][][]): [number, number][] {
  const rare = per.reduce((a, b) => (b.length < a.length ? b : a));
  const has = (at: [number, number][], i: number) => { let lo = 0, hi = at.length; while (lo < hi) { const m = (lo + hi) >> 1; if (at[m][0] < i - NEAR) lo = m + 1; else hi = m; } return lo < at.length && at[lo][0] <= i + NEAR; };
  const near = rare.filter(([i]) => per.every((p) => p === rare || has(p, i)));
  return near.length ? near : rare.slice(0, 1);
}

/** Search one book's units, one way (src/textmatch.ts waysOf). Excerpts are cut at word boundaries, about eight words
 *  each side. */
export function searchUnits(units: Unit[], query: string, o: Options, way: Way = 'plain', limit = 200): { hits: Hit[]; total: number } {
  const terms = compile(query, { exact: o.exact, wholeWord: o.wholeWord, way }, o.mode !== 'phrase');
  const hits: Hit[] = []; let total = 0;
  if (!terms.length) return { hits, total };
  const written = terms[0].raw;
  units.forEach((u, ui) => {
    const text = written ? flat(u.text) : formOf(u);
    const per = terms.map((term) => { const at: [number, number][] = []; for (let m = term.next(text, 0); m; m = term.next(text, m[0] + m[1])) at.push(m); return at; });
    // All words: each must be on the page (or in the chapter); any word: one is enough.
    if (o.mode === 'all' && per.some((at) => !at.length)) return;
    const places = per.length === 1 ? per[0] : o.mode === 'all' ? together(per) : per.flat().sort((a, b) => a[0] - b[0]);
    total += places.length;
    let raw = '', map: Int32Array | null = null;
    for (const [i, len] of places.slice(0, Math.max(0, limit - hits.length))) {
      if (!raw) { raw = flat(u.text); if (!written) map = normalizeForSearch(raw).map; }
      const s = map ? map[i] : i, e = map ? map[Math.min(map.length - 1, i + len)] : i + len;
      const clean = (x: string) => x.replace(/ـ/g, '').replace(/[\ue000-\uf8ff]/g, '').replace(/\s+/g, ' ');
      const near = wordsAround(raw.slice(0, s), raw.slice(e), 70);
      let page: string | undefined; for (const [from, name] of u.pages ?? []) { if (from > s) break; page = name; }
      hits.push({ unit: ui, label: u.label, page, at: s / raw.length, match: clean(raw.slice(s, e)), before: clean(near.before), after: clean(near.after) });
    }
  });
  return { hits, total };
}
/** Pages that are pictures: too few letters on them, for the pages there are, to be a book's text (a scan's cover page and
 *  its stamps are what there is). */
export function scanned(book: Book, units: Unit[]): boolean {
  let left = 20 * units.length; if (book.format !== 'pdf') return false;
  for (const u of units) { left -= u.text.match(/\p{L}/gu)?.length ?? 0; if (left <= 0) return false; }
  return true;
}

/** Where the reader should go when a result is opened (read once by the reader as the book opens). */
export type Jump = Place & { id: string; q: string; unit: number };
export function setJump(j: Jump): void { try { sessionStorage.setItem('kr.searchJump', JSON.stringify(j)); } catch { /* private mode */ } }
export function takeJump(id: string): Jump | null {
  try { const raw = sessionStorage.getItem('kr.searchJump'); if (!raw) return null; const j = JSON.parse(raw) as Jump; if (j.id !== id) return null; sessionStorage.removeItem('kr.searchJump'); return j; } catch { return null; }
}

/** Where to come back to from a result: the search as it was (query, which books, how far down the list), so
 *  going back from the book opens it again with its results. */
export type Return = { q: string; scope: { kind: 'all' } | { kind: 'folder'; id: string } | { kind: 'picked'; ids: string[]; leaveOut: boolean }; scroll: number; shown: Record<string, number> };
export function setReturn(r: Return): void { try { sessionStorage.setItem('kr.searchReturn', JSON.stringify(r)); } catch { /* private mode */ } }
export function takeReturn(): Return | null {
  try { const raw = sessionStorage.getItem('kr.searchReturn'); if (!raw) return null; sessionStorage.removeItem('kr.searchReturn'); return JSON.parse(raw) as Return; } catch { return null; }
}

/** A PDF's page texts kept from an earlier reading (by this search or the reader's own), or null. */
export async function storedPages(book: Book): Promise<string[] | null> {
  const m = inMemory(book); if (m) return m.map((u) => u.text);
  const stored = await db.getText(book.id).catch(() => null);
  if (!stored || stored.key !== keyOf(book)) return null;
  remember(book, stored.units);
  return stored.units.map((u) => u.text);
}
/** The page texts of a PDF read so far by the reader, not yet all (page n at n − 1; null: none kept). Kept apart from
 *  a whole one — another key —, so neither this search nor the reader's takes it for the book's text. */
const partKey = (b: Book) => `part:${keyOf(b)}`;
export async function partialPages(book: Book): Promise<(string | null)[] | null> {
  const stored = await db.getText(book.id).catch(() => null);
  if (!stored || stored.key !== partKey(book)) return null;
  const out: (string | null)[] = [];
  for (const u of stored.units) { const n = Number(u.label); if (Number.isInteger(n) && n >= 1) out[n - 1] = u.text; }
  return out;
}
/** Keep the page texts read so far (the reader's reading in idle moments goes on from them next time) — never over the
 *  whole text, kept meanwhile by a search. */
export async function storePartialPages(book: Book, texts: (string | null)[]): Promise<void> {
  if (inMemory(book)) return;
  const now = await db.getText(book.id).catch(() => null);
  if (now && now.key === keyOf(book)) return;
  const units = texts.flatMap((text, i) => (typeof text === 'string' ? [{ label: String(i + 1), text }] : []));
  if (units.length) await db.putText(book.id, { key: partKey(book), units }).catch(() => undefined);
}
/** The contents made from a PDF's headings (src/formats/pdf.ts headings), kept beside its text, so they are read once. */
const tocId = (b: Book) => `${b.id}:toc`;
export async function storedHeadings(book: Book): Promise<TocItem[] | null> {
  const x = await db.getText(tocId(book)).catch(() => null);
  return x && x.key === `toc1:${keyOf(book)}` ? x.units.map((u) => { const [depth, page] = u.text.split(' ').map(Number); return { label: u.label, depth, page, anchor: '' }; }) : null;
}
export async function storeHeadings(book: Book, toc: TocItem[]): Promise<void> {
  await db.putText(tocId(book), { key: `toc1:${keyOf(book)}`, units: toc.map((x) => ({ label: x.label, text: `${x.depth} ${x.page}` })) }).catch(() => undefined);
}
/** Keep a PDF's page texts once the reader has read them all (its search across books is then quick too). */
export async function storePages(book: Book, texts: string[]): Promise<void> {
  if (inMemory(book)) return;
  const units = texts.map((text, i) => ({ label: String(i + 1), text }));
  remember(book, units);
  await db.putText(book.id, { key: keyOf(book), units }).catch(() => undefined);
}
