// Searching many books at once. Each book is read once into its units — a PDF's pages (in reading order, as the
// reader's text layer has them), a flowing book's chapters — and kept on the device, so later searches are
// quick; the units are then searched with the same normalisation as the in-book search (Arabic harakat,
// tatweel and letter variants, vertical and full-width forms, case), or exactly, as chosen.
import { db, type Book, type TextUnit } from './db';
import { cmapsUrl } from './slim';
import { normalizeForSearch, searchFormOf, wordsAround, type TocItem } from './formats/types';
import { flowHandlerFor } from './formats';
import { busyNow } from './busy';
import { namesSearchForm } from './booktitles';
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
const memoryGb = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
const MEMO_CHARS = memoryGb <= 4 ? 6_000_000 : 24_000_000;
let letGo = 0;
function remember(book: Book, units: Unit[]): void {
  const id = book.id;
  memo.delete(id); memo.set(id, { key: keyOf(book), units });
  let total = 0; for (const m of memo.values()) for (const x of m.units) total += x.text.length;
  for (const [k, m] of memo) { if (total <= MEMO_CHARS || k === id) break; memo.delete(k); for (const x of m.units) total -= x.text.length; }
  // (Not asked for again for a while — the search is over, a book is being read —: let go of, a hundred megabytes of it.)
  window.clearTimeout(letGo); letGo = window.setTimeout(() => memo.clear(), memoryGb <= 4 ? 60_000 : 300_000);
}
/** The text in memory — of the file as it is now: a book fetched piece by piece grows, and its text of before is let go. */
const inMemory = (book: Book): Unit[] | null => { const m = memo.get(book.id); return m && m.key === keyOf(book) ? m.units : null; };
// (The version goes up whenever the way text is read changes, so books are read again rather than searched
// in text kept from before. A PDF's pages have not changed since 4: 5 is ruby's readings left out of the others.)
const keyOf = (b: Book) => `v${b.format === 'pdf' ? 4 : 5}:${b.size ?? 0}:${b.fileName ?? ''}`;

// (Which books' text is kept, and of which file and version: one small record, so that telling a kept book from one to be
// read does not read every text.)
const LIST = '#kept';
let kept: Promise<Map<string, string>> | null = null;
const keptKeys = (): Promise<Map<string, string>> => (kept ??= db.getText(LIST).then((x) => new Map((x?.units ?? []).map((u) => [u.label, u.text]))));
async function noteKept(book: Book): Promise<void> {
  const m = await keptKeys(); if (m.get(book.id) === keyOf(book)) return;
  m.set(book.id, keyOf(book));
  await db.putText(LIST, { key: LIST, units: [...m].map(([label, text]) => ({ label, text })) });
}

/** `onPage`: told as a PDF's pages are read. `live`: asked between them — once false the reading stops, what was read of it
 *  kept (partialPages). `aside`: read to be kept, not to be searched now — not held in memory. */
type Reading = { onPage?: (n: number, total: number) => void; live?: () => boolean; aside?: boolean };
// (A flowing book is read in one piece: a search begun again meanwhile waits for it, rather than reading it twice.)
const flowing = new Map<string, Promise<Unit[]>>();

/** A book's text units: from the device's store when read before, else read now (and stored). */
export async function unitsOf(book: Book, o: Reading = {}): Promise<Unit[] | 'protected' | 'unreadable' | 'stopped'> {
  const key = keyOf(book);
  const m = inMemory(book); if (m) { remember(book, m); return m; }
  const stored = await db.getText(book.id);
  if (stored && stored.key === key) { if (!o.aside) remember(book, stored.units); void noteKept(book); return stored.units; }
  const file = await db.getFile(book.id);
  if (!file) return 'unreadable';
  let units: Unit[];
  try {
    if (book.format === 'pdf') {
      const r = await pdfUnits(book, file, o);
      if (typeof r === 'string') return r;
      units = r;
    } else {
      let p = flowing.get(book.id);
      if (!p) { p = book.format === 'webnovel' ? novelUnits(file) : book.format === 'shamela' ? shamelaUnits(file) : flowUnits(book, file); flowing.set(book.id, p); }
      try { units = await p; } finally { flowing.delete(book.id); }
    }
  } catch (err) { console.warn('search: cannot read', book.title, err); return 'unreadable'; }
  if (!o.aside) remember(book, units);
  void db.putText(book.id, { key, units }).then(() => noteKept(book));
  return units;
}

async function pdfUnits(book: Book, file: Blob, { onPage, live }: Reading): Promise<Unit[] | 'protected' | 'stopped'> {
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
    // (On from the pages the reader, or a search that was stopped, has read already.)
    const N = o.doc.numPages, texts: (string | null)[] = (await partialPages(book)) ?? [];
    // (A few pages asked of the worker ahead, so it reads them while the one before is laid out here.)
    const ask = (n: number) => o.doc.getPage(n).then(async (page) => { const text = await pageReadingText(page); page.cleanup(); return text; });
    const ahead = new Map<number, Promise<string>>();
    for (let n = 1; n <= N; n++) {
      if (live && !live()) { ahead.forEach((p) => void p.catch(() => undefined)); await storePartialPages(book, texts); return 'stopped'; }
      if (typeof texts[n - 1] !== 'string') {
        for (let k = n; k <= Math.min(N, n + 3); k++) if (typeof texts[k - 1] !== 'string' && !ahead.has(k)) ahead.set(k, ask(k));
        texts[n - 1] = await ahead.get(n)!;
        ahead.delete(n);
      }
      onPage?.(n, N);
      if (n % 10 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    return Array.from({ length: N }, (_, i) => ({ label: String(i + 1), text: texts[i]! }));
  } finally { o.destroy(); }
}

/** The books in the order a search goes through them, and shows what it finds: those whose text is kept first (the rest
 *  must be read first, which takes a while); of each, the ones whose title or author has the words, then the last opened. */
export async function searchOrder(books: Book[], query: string): Promise<Book[]> {
  const words = searchFormOf(query).split(/\s+/).filter(Boolean), have = await keptKeys();
  const rank = new Map(books.map((b) => { const k = namesSearchForm(b); return [b, (have.get(b.id) === keyOf(b) ? 0 : 2) + (words.length && words.every((w) => k.includes(w)) ? 0 : 1)]; }));
  return [...books].sort((a, b) => rank.get(a)! - rank.get(b)! || (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0) || b.addedAt - a.addedAt);
}

/** The library page left alone: its books not read yet are read for searching, one at a time, the last opened first, so the
 *  first search does not wait for them. Only while nothing moves, no sheet is open and nothing else is being done; a PDF
 *  stops between two pages at a touch. (Not on a phone with little memory, nor a very big file: those when searched.) */
export function readAhead(books: () => Book[]): () => void {
  if (memoryGb <= 2) return () => undefined;
  const QUIET = 4000, BIG = 50e6, BEGUN = 'kr.readahead', EVENTS = ['scroll', 'wheel', 'touchstart', 'touchmove', 'keydown', 'pointerdown'];
  let on = true, timer = 0, moved = performance.now();
  const touched = () => { moved = performance.now(); };
  for (const ev of EVENTS) window.addEventListener(ev, touched, { capture: true, passive: true });
  const calm = () => on && !document.hidden && performance.now() - moved > QUIET && !document.querySelector('.sheet') && !busyNow().length;
  const idle = () => new Promise<void>((r) => { const w = window as unknown as { requestIdleCallback?: (cb: () => void) => number }; if (w.requestIdleCallback) w.requestIdleCallback(() => r()); else setTimeout(r, 200); });
  // (A book begun and never finished — the app ended under it — is not begun again by itself: it may be what ended it.)
  const begun = (): string[] => { try { return JSON.parse(localStorage.getItem(BEGUN) ?? '[]') as string[]; } catch { return []; } };
  const note = (list: string[]) => { try { localStorage.setItem(BEGUN, JSON.stringify(list.slice(-50))); } catch { /* private mode */ } };
  const passed = new Set(begun());
  const turn = async () => {
    let next: Book | undefined;
    if (calm()) await idle();
    if (calm()) {
      const have = await keptKeys();
      next = books().filter((b) => searchable(b) && !passed.has(b.id) && (b.size ?? 0) < BIG && have.get(b.id) !== keyOf(b)).sort((a, b) => (b.lastOpenedAt ?? b.addedAt) - (a.lastOpenedAt ?? a.addedAt))[0];
      if (next && calm()) {
        const id = next.id; note([...begun(), id]);
        const r = await unitsOf(next, { live: calm, aside: true });
        note(begun().filter((x) => x !== id)); if (r === 'protected' || r === 'unreadable') passed.add(id);
      }
    } else next = books()[0];
    if (on) timer = window.setTimeout(() => void turn(), next ? 1000 : 15000);
  };
  timer = window.setTimeout(() => void turn(), QUIET);
  return () => { on = false; window.clearTimeout(timer); for (const ev of EVENTS) window.removeEventListener(ev, touched, { capture: true }); };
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
export type Jump = Place & { id: string; q: string; unit: number; o: Options };
export function setJump(j: Jump): void { try { sessionStorage.setItem('kr.searchJump', JSON.stringify(j)); } catch { /* private mode */ } }
export function takeJump(id: string): Jump | null {
  try { const raw = sessionStorage.getItem('kr.searchJump'); if (!raw) return null; const j = JSON.parse(raw) as Jump; if (j.id !== id) return null; sessionStorage.removeItem('kr.searchJump'); return j; } catch { return null; }
}

/** What to look for in the open book, so that its own search holds the result opened: all the words, or any, were looked for
 *  each by itself, and it was found by one of them. */
export const soughtBy = (j: Jump): { q: string; rules: { wholeWord: boolean; exact: boolean } } => ({ q: j.o.mode === 'phrase' ? j.q : j.match.trim(), rules: { wholeWord: j.o.wholeWord, exact: j.o.exact } });

/** Where to come back to from a result: the search as it was (query, which books, how far down the list), so
 *  going back from the book opens it again with its results. */
export type Return = { q: string; scope: { kind: 'all' } | { kind: 'folder'; id: string } | { kind: 'picked'; ids: string[]; leaveOut: boolean }; scroll: number; shown: Record<string, number>;
  /** The books that had results, in their order: opening one makes it the last opened, and it would come first. */ order?: string[];
  /** The book the words were picked in: Back, with the search closed, goes to it. */ from?: string };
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
  await db.putText(book.id, { key: keyOf(book), units });
  void noteKept(book);
}
