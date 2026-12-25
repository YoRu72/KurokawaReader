// A chapter's pages looked at before it is read (views/manga/peek.ts draws them). Nothing is asked for before start();
// then only the pictures in sight, two at a time; closed, everything under way stops. A place that fails gives way to the
// next place of the same upload, as in the reader (readRun.ts); a check, a refusal or no connection stops the rest.
// What came is kept for some minutes: the reader that opens the chapter takes it from here and asks for none of it again.
import { fetchPicture, offline, PageError } from './chapterPages';
import { errorOf, worse, type FileChapter } from './readRun';

/** Pictures at once. */
export const AT_ONCE = 2;
const LIST_WAIT = 30_000, LIVE = 5 * 60_000, MOST = 32e6;

/* ---------- what was seen, for the reader ---------- */
export class Shelf {
  private lists = new Map<string, { list: string[]; at: number }>(); private pics = new Map<string, { b: Blob; at: number }>(); private held = 0; private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(private live = LIVE, private most = MOST) {}
  private fresh<T extends { at: number }>(x: T | undefined): T | undefined { return x && Date.now() - x.at < this.live ? x : undefined; }
  private wait(): void { clearTimeout(this.timer); this.timer = setTimeout(() => this.clear(), this.live); (this.timer as { unref?: () => void }).unref?.(); }
  keepList(sourceId: string, url: string, list: string[]): void { this.lists.set(`${sourceId}|${url}`, { list, at: Date.now() }); this.wait(); }
  list(sourceId: string, url: string): string[] | undefined { return this.fresh(this.lists.get(`${sourceId}|${url}`))?.list; }
  dropList(sourceId: string, url: string): void { this.lists.delete(`${sourceId}|${url}`); }
  /** Given once: addresses live for minutes, so whoever asks again gets new ones from the engine. */
  takeList(sourceId: string, url: string): string[] | undefined { const l = this.list(sourceId, url); this.dropList(sourceId, url); return l; }
  keepPicture(src: string, b: Blob): void {
    this.dropPicture(src); this.pics.set(src, { b, at: Date.now() }); this.held += b.size; this.wait();
    for (const k of this.pics.keys()) { if (this.held <= this.most) break; this.dropPicture(k); }
  }
  picture(src: string): Blob | undefined { return this.fresh(this.pics.get(src))?.b; }
  dropPicture(src: string): void { const x = this.pics.get(src); if (x) { this.held -= x.b.size; this.pics.delete(src); } }
  /** … and no longer held here. */
  takePicture(src: string): Blob | undefined { const b = this.picture(src); this.dropPicture(src); return b; }
  get bytes(): number { return this.held; }
  clear(): void { clearTimeout(this.timer); this.lists.clear(); this.pics.clear(); this.held = 0; }
}
export const shelf = new Shelf();
/** The page of a site a chapter stands on, for the browser: extensions give a part of an address as well, and only a web address is opened. */
export function webAt(url: string | undefined, home = ''): string { for (const x of [url, home]) if (x) try { const u = new URL(x, home || undefined); if (/^https?:$/.test(u.protocol)) return u.href; } catch { /* its first page */ } return ''; }

/* ---------- one upload ---------- */
export interface PeekPlace { sourceId: string; url: string }
export interface PeekPage { at: number; piece: number; k: number; state: 'queue' | 'load' | 'ready' | 'error'; error?: PageError; /** (chapterPages.ts NetPage) */ anew?: boolean }
export interface PeekFrom {
  /** The places of the upload, the one chosen first; each is the chapter whole, or its parts one after another. */
  tries: PeekPlace[][];
  /** The chapter as a file on the device: then nothing is asked. */
  file?: () => Promise<FileChapter | null>;
}
export interface PeekHost {
  addresses(sourceId: string, url: string, signal: AbortSignal): Promise<string[]>;
  picture?: typeof fetchPicture;
  /** The list came, more of it came, or it could not be had. */
  told(): void;
  /** A page's picture, or null: it was lost (`error`). */
  page(p: PeekPage, picture: Blob | null): void;
  listWait?: number; shelf?: Shelf;
}
/** After these nothing more is asked until the reader says so. */
const STOP = new Set<PageError['why']>(['offline', 'needs-page', 'limited', 'locked']);
/** … and after these the address is asked for once more: it may only have grown old. */
const STALE = new Set<PageError['why']>(['expired', 'gone', 'network', 'source']);

export class PeekRun {
  pages: PeekPage[] = []; state: 'idle' | 'list' | 'ready' | 'failed' = 'idle'; why?: PageError;
  /** Which place it is read from. */ tryAt = 0;
  private srcs: string[][] = []; private file: FileChapter | null = null; private sight = new Set<number>(); private busy = new Map<PeekPage, AbortController>();
  private stop = new AbortController(); private halt?: PageError; private renewed = new Map<number, Promise<void>>(); private adding = false; private tailWhy?: PageError; private keep: Shelf; private fileLost = false;
  constructor(private from: PeekFrom, private host: PeekHost) { this.keep = host.shelf ?? shelf; }

  get place(): PeekPlace | undefined { return this.from.tries[this.tryAt]?.[0]; }
  /** Read from the file: it is there, and nobody has found that it cannot be read. */ get onDevice(): boolean { return !!this.from.file && !this.fileLost; }
  /** The next part of the chapter could not be had. */ get tail(): PageError | undefined { return this.tailWhy; }
  /** Every part's list is here: this many pages, no more. */
  get whole(): boolean { return this.state === 'ready' && (!!this.file || this.srcs.length >= (this.from.tries[this.tryAt]?.length ?? 0)); }
  get loading(): number { return this.busy.size; }
  /** What keeps the pages away: the list could not be had, the rest was stopped, or not one picture came. */
  get trouble(): PageError | undefined {
    if (this.state === 'failed') return this.why; if (this.halt) return this.halt; if (this.state !== 'ready' || this.busy.size) return undefined;
    const seen = this.pages.filter((p) => p.state !== 'queue'); return seen.length && seen.every((p) => p.state === 'error') && ![...this.sight].some((i) => this.pages[i]?.state === 'queue') ? seen[0].error : undefined;
  }

  start(): void { if (this.state === 'idle') void this.open(this.tryAt); }
  /** Not looked at now: what is under way stops, what came stays. */
  rest(): void { this.stop.abort(); this.stop = new AbortController(); this.sight.clear(); this.drop(); if (this.state === 'list') this.state = 'idle'; this.adding = false; }
  close(): void { this.rest(); this.state = 'idle'; this.pages = []; }
  /** Asked for again by hand, or the connection is back. `sourceId`: that place first (its site's check was passed). */
  again(sourceId?: string): void {
    this.halt = undefined; this.tailWhy = undefined; this.renewed.clear(); const i = sourceId ? this.from.tries.findIndex((t) => t[0].sourceId === sourceId) : -1; if (i > 0) this.from.tries.unshift(...this.from.tries.splice(i, 1));
    if (this.state !== 'ready') { this.rest(); void this.open(0); return; } for (const p of this.pages) if (p.state === 'error') { p.state = 'queue'; p.error = undefined; } this.host.told(); this.pump();
  }
  /** One picture asked for again. */
  retry(at: number): void { const p = this.pages[at]; if (p?.state !== 'error') return; p.anew = true; if (this.halt) { this.again(); return; } p.state = 'queue'; p.error = undefined; this.renewed.delete(p.piece); this.pump(); }
  /** Its small picture was let go: it is made again when it is in sight. */
  forget(at: number): void { const p = this.pages[at]; if (p?.state === 'ready') p.state = 'queue'; }
  /** What came is no picture: not kept, so that it is fetched when it is asked for again. */
  bad(at: number): void { const p = this.pages[at]; if (!p) return; const src = this.srcs[p.piece]?.[p.k]; if (src) this.keep.dropPicture(src); p.anew = true; this.lose(p, new PageError('unreadable')); }
  /** The pages in sight now. */
  see(at: Iterable<number>): void { this.sight = new Set(at); this.pump(); }

  private drop(): void { for (const [p, ac] of this.busy) { p.state = 'queue'; ac.abort(); } this.busy.clear(); }
  private add(piece: number, n: number): void { const at = this.pages.length; for (let k = 0; k < n; k++) this.pages.push({ at: at + k, piece, k, state: 'queue' }); }

  /** The list, from the first place that answers. */
  private async open(first: number): Promise<void> {
    const { signal } = this.stop, { tries, file } = this.from; this.state = 'list'; this.why = undefined; this.pages = []; this.srcs = []; this.file = null; this.fileLost = false; this.renewed.clear(); this.host.told(); let why: PageError | undefined;
    if (file) { const f = await file().catch(() => null); if (signal.aborted) return; if (f?.count) { this.file = f; this.add(0, f.count); this.state = 'ready'; this.host.told(); this.pump(); return; } this.fileLost = true; why = new PageError('unreadable'); }
    for (let i = first; i < tries.length; i++) {
      this.tryAt = i; if (i > first) this.host.told();
      try { const l = await this.list(tries[i][0], signal); if (signal.aborted) return; this.srcs = [l]; this.add(0, l.length); this.state = 'ready'; this.host.told(); this.pump(); return; }
      catch (e) { if (signal.aborted) return; why = worse(why, errorOf(e, tries[i][0].sourceId)); if (why.why === 'offline') break; }
    }
    this.state = 'failed'; this.why = why ?? new PageError('gone'); this.host.told();
  }
  /** The addresses at a place, within a limit of time. */
  private async list(at: PeekPlace, signal: AbortSignal): Promise<string[]> {
    const had = this.keep.list(at.sourceId, at.url); if (had) return had; const ac = new AbortController(); let late = false; const stop = (): void => ac.abort(); const t = setTimeout(() => { late = true; ac.abort(); }, this.host.listWait ?? LIST_WAIT); signal.addEventListener('abort', stop);
    try {
      const never = new Promise<never>((_, no) => ac.signal.addEventListener('abort', () => no(new Error('aborted')), { once: true })); const l = await Promise.race([this.host.addresses(at.sourceId, at.url, ac.signal), never]);
      if (!l.length) throw new PageError('source', 'no pages', { sourceId: at.sourceId }); this.keep.keepList(at.sourceId, at.url, l); return l;
    } catch (e) { if (late) throw new PageError(offline() ? 'offline' : 'silent', undefined, { sourceId: at.sourceId }); throw e; } finally { clearTimeout(t); signal.removeEventListener('abort', stop); }
  }
  /** The next part of a chapter that is cut into parts, when the end of what is known is in sight. */
  private async more(): Promise<void> {
    const parts = this.from.tries[this.tryAt] ?? [], { signal } = this.stop, piece = this.srcs.length; if (this.adding || this.tailWhy || this.whole || this.state !== 'ready' || !this.sight.size || Math.max(...this.sight) < this.pages.length - 3) return; this.adding = true;
    try { const l = await this.list(parts[piece], signal); if (signal.aborted) return; this.srcs.push(l); this.add(piece, l.length); } catch (e) { if (signal.aborted) return; this.tailWhy = errorOf(e, parts[piece].sourceId); if (STOP.has(this.tailWhy.why)) this.halt = this.tailWhy; }
    this.adding = false; this.host.told(); this.pump();
  }

  private pump(): void {
    if (this.state !== 'ready' || this.halt) return; void this.more(); const waits = (): PeekPage[] => [...this.sight].sort((a, b) => a - b).map((i) => this.pages[i]).filter((p) => p?.state === 'queue');
    // (What was seen a moment ago needs no asking.)
    if (!this.file) for (const p of waits()) { const b = this.keep.picture(this.srcs[p.piece][p.k]); if (b) { p.state = 'ready'; this.host.page(p, b); } }
    const want = waits(); let free = AT_ONCE - this.busy.size;
    // (One that went out of sight gives up its place to one that is in it.)
    for (const [p, ac] of [...this.busy]) { if (free >= Math.min(want.length, AT_ONCE)) break; if (!this.sight.has(p.at)) { this.busy.delete(p); p.state = 'queue'; ac.abort(); free++; } }
    for (const p of want.slice(0, Math.max(0, free))) void this.load(p);
  }
  private async load(p: PeekPage): Promise<void> {
    const ac = new AbortController(); this.busy.set(p, ac); p.state = 'load';
    try { const b = await this.picture(p, ac.signal); if (this.busy.get(p) !== ac) return; this.busy.delete(p); p.state = 'ready'; p.anew = false; this.host.page(p, b); }
    catch (e) {
      if (this.busy.get(p) !== ac) return; this.busy.delete(p); if (this.lose(p, this.file ? new PageError('unreadable') : errorOf(e, this.place?.sourceId))) return;
    }
    this.pump();
  }
  /** A page that did not come. True: it goes on at another place. */
  private lose(p: PeekPage, x: PageError): boolean {
    p.state = 'error'; p.error = x;
    if (STOP.has(x.why)) { this.halt = x; this.drop(); }
    // (Not one picture comes from here: another place has the same upload.)
    else if (!this.file && !this.pages.some((y) => y.state === 'ready') && this.pages.filter((y) => y.state === 'error').length >= Math.min(2, this.pages.length) && this.tryAt + 1 < this.from.tries.length) { this.stop.abort(); this.stop = new AbortController(); this.adding = false; this.drop(); void this.open(this.tryAt + 1); return true; }
    this.host.page(p, null); return false;
  }
  private async picture(p: PeekPage, signal: AbortSignal): Promise<Blob> {
    if (this.file) return this.file.read(p.at); const get = async (): Promise<Blob> => { const src = this.srcs[p.piece][p.k], b = await (this.host.picture ?? fetchPicture)(src, signal, () => undefined, undefined, p.anew); this.keep.keepPicture(src, b); return b; };
    try { return await get(); }
    catch (e) {
      if (signal.aborted || !STALE.has(errorOf(e).why)) throw e; const at = this.from.tries[this.tryAt][p.piece], n = this.srcs[p.piece].length;
      if (!this.renewed.has(p.piece)) { this.keep.dropList(at.sourceId, at.url); this.renewed.set(p.piece, this.list(at, this.stop.signal).then((l) => { if (l.length === n) this.srcs[p.piece] = l; })); }
      await this.renewed.get(p.piece); if (signal.aborted) throw e; return get();
    }
  }
}
