// The pages of one chapter, fetched as they are read. A TypeScript adaptation of Mihon's
// app/src/main/java/eu/kanade/tachiyomi/ui/reader/loader/HttpPageLoader.kt (© 2015 Javier Tomás, © 2024 Mihon Open Source
// Project, Apache License 2.0; changed: written anew for the browser, several places per page, a limit on what is held):
//   · the page looked at comes first and alone, then the next, the one before, those after it, those before it, in
//     groups that grow (1, 2, 3, 4, 5, 5 …); what is under way and no longer among the first three groups is stopped;
//   · with little loaded ahead (a metered connection) only the page before and the four after it;
//   · a page that failed is asked for again when it is looked at again; a chapter not being read loads what it is told to.
// And what is not in the original: a page that sends nothing for a while is given up and asked for elsewhere, no more than
// a limit is held in memory (the farthest let go), and nothing is lost when a page changes its place in the run.
import { imageSize } from '../../../../shared/comic-ts/imagesize';
import type { ComicPage, PageSource } from '../../../../shared/comic-ts/pages';

export type PageWhy = 'offline' | 'silent' | 'needs-page' | 'limited' | 'locked' | 'gone' | 'expired' | 'network' | 'source' | 'unreadable';
export class PageError extends Error {
  constructor(public why: PageWhy, message = why as string, public detail: { sourceId?: string; url?: string; retryAfter?: number; /** `source`: the site turns this connection, or this country, away. */ why?: 'refused' | 'country' } = {}) { super(message); this.name = 'PageError'; }
}
const WHY: Record<string, PageWhy> = { 'needs-page': 'needs-page', limited: 'limited', locked: 'locked', gone: 'gone', 'no-engine': 'expired', network: 'network' };
export const whyOf = (kind: string | undefined): PageWhy => WHY[kind ?? ''] ?? 'source';
export const offline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;

/** Nothing received for this long: the page does not answer. */
export const SILENT = 25_000;
const SLOW = 4000;
/** One picture. `tell`: how much of it is here (0–1), where its length is known. `anew`: nothing kept on the way will do. */
export async function fetchPicture(src: string, signal: AbortSignal, tell: (part: number) => void, silent = SILENT, anew = false): Promise<Blob> {
  const ac = new AbortController(); let quiet = false; let timer: ReturnType<typeof setTimeout>;
  // (One timer for the whole picture: looked at again when it rings, not wound up anew for each piece that comes.)
  let heard = 0; const ring = (): void => { const left = heard + silent - performance.now(); if (left > 1) { timer = setTimeout(ring, left); return; } quiet = true; ac.abort(); }; const wait = (): void => { heard = performance.now(); };
  const stop = (): void => ac.abort(); if (signal.aborted) stop(); signal.addEventListener('abort', stop); wait(); timer = setTimeout(ring, silent);
  try {
    const r = await fetch(src, { signal: ac.signal, ...(anew ? { cache: 'reload' as const } : {}) });
    if (!r.ok) {
      const e = (await r.json().catch(() => null)) as { error?: { kind?: string; message?: string; url?: string; retryAfter?: number } } | null; const k = e?.error?.kind;
      throw new PageError(k ? whyOf(k) : r.status === 403 ? 'expired' : r.status === 404 || r.status === 410 ? 'gone' : r.status === 429 ? 'limited' : 'source', e?.error?.message ?? `HTTP ${r.status}`, { url: e?.error?.url, retryAfter: e?.error?.retryAfter });
    }
    const all = Number(r.headers.get('content-length')) || 0, type = r.headers.get('content-type') ?? ''; if (!r.body) { const b = await r.blob(); if (!b.size) throw new PageError('source', 'empty'); return b; }
    const got: BlobPart[] = []; let n = 0; const rd = r.body.getReader();
    for (;;) { const { done, value } = await rd.read(); if (done) break; wait(); got.push(value as BlobPart); n += value.length; if (all) tell(Math.min(1, n / all)); }
    if (!n) throw new PageError('source', 'empty'); if (all && n < all) throw new PageError('network', 'cut short');
    return new Blob(got, { type });
  } catch (e) {
    if (signal.aborted) throw e; if (quiet) throw new PageError(offline() ? 'offline' : 'silent'); if (e instanceof PageError) throw e; throw new PageError(offline() ? 'offline' : 'network', String((e as Error)?.message ?? e));
  } finally { clearTimeout(timer!); signal.removeEventListener('abort', stop); }
}

export type PageState = 'queue' | 'load' | 'ready' | 'error';
export interface NetPage extends ComicPage {
  id: number;
  /** Its place in its own chapter, from 0. */
  at: number;
  state: PageState;
  error?: PageError;
  /** The picture, while it is held. */
  data: Blob | null;
  /** Let go to keep within the limit: fetched again when it is wanted, not ahead. */
  dropped?: boolean;
  /** What came was no picture, or the reader asks for it again: fetched from its site, not from what was kept of it. */
  anew?: boolean;
  /** Which upload of the chapter it belongs to (a chapter in parts has several), and its place in it. */
  piece: number; k: number;
}
export interface LoaderHost {
  /** The picture of a page: every place is tried here; what is thrown is final. */
  get(p: NetPage, signal: AbortSignal, tell: (part: number) => void): Promise<Blob>;
  /** Everything ahead, or only a few (a metered connection). */
  ahead(): 'all' | 'few';
  /** A page came, or was lost. */
  settled?(p: NetPage): void;
}

/** The size of a kind whose header is not read here, by decoding it once. */
async function decodedSize(b: Blob): Promise<{ w: number; h: number } | null> {
  const u = URL.createObjectURL(b), i = new Image(); i.src = u; try { await i.decode(); return { w: i.naturalWidth, h: i.naturalHeight }; } catch { return null; } finally { URL.revokeObjectURL(u); }
}

let ids = 0;
/** The pages of one chapter and the order they are fetched in. */
export class ChapterPages {
  pages: NetPage[] = [];
  /** The page looked at; null: the chapter is not being read. */
  private cur: number | null = null;
  private busy = new Map<NetPage, AbortController>();
  private waiters = new Map<NetPage, { ok: (b: Blob) => void; no: (e: unknown) => void; near: boolean }[]>();
  private tells = new Map<NetPage, Set<(part: number) => void>>();
  private wanted = new Set<NetPage>();
  private first = 0;
  private run = 0;
  private kicked = false;
  closed = false;

  constructor(readonly no: number, private host: LoaderHost, pieces: { name: string }[][]) { this.fill(pieces); }
  private fill(pieces: { name: string }[][]): void {
    let at = 0; this.pages = pieces.flatMap((list, piece) => list.map((x, k): NetPage => { const p: NetPage = { index: 0, id: ++ids, at: at++, name: x.name, chapter: this.no, state: 'queue', data: null, piece, k, blob: () => this.want(p) }; return p; }));
  }

  /** The page `i` is on the screen. */
  look(i: number): void { this.cur = i; this.kick(); }
  /** Not being read now: what is under way ahead is stopped, only what the viewer waits for goes on. */
  rest(): void { this.cur = null; this.first = 0; this.kick(); }
  /** Before it is read: its first pages. */
  start(n: number): void { this.first = Math.max(this.first, n); this.kick(); }
  /** The first pages are here (or cannot be had). */
  begun(n: number): boolean { return this.pages.slice(0, n).every((p) => p.state === 'ready' || p.state === 'error'); }
  get settledAll(): boolean { return this.pages.every((p) => p.state === 'ready' || p.state === 'error' || p.dropped); }

  /** A page's picture, fetched now if it is not here. `near` false: it may be left waiting without being fetched for it. */
  want(p: NetPage): Promise<Blob> {
    if (p.data) return Promise.resolve(p.data); if (this.closed) return Promise.reject(new Error('released'));
    if (p.state === 'error') return Promise.reject(p.error ?? new PageError('source'));
    this.wanted.add(p); p.dropped = false;
    return new Promise((ok, no) => { const l = this.waiters.get(p) ?? []; l.push({ ok, no, near: true }); this.waiters.set(p, l); this.kick(); });
  }
  asked(p: NetPage): boolean { return this.wanted.has(p); }
  /** Pages the viewer has near the screen now; what only waited for the others is let go, and after a jump what was under way there. */
  near(set: ReadonlySet<NetPage>): void { for (const p of this.wanted) if (!set.has(p)) this.wanted.delete(p); for (const p of set) if (p.state !== 'ready') this.wanted.add(p); this.kick(); }
  tellOf(p: NetPage, f: (part: number) => void): () => void { const s = this.tells.get(p) ?? new Set(); s.add(f); this.tells.set(p, s); return () => { s.delete(f); if (!s.size && this.tells.get(p) === s) this.tells.delete(p); }; }
  /** Asked for again after it was lost. */
  again(p: NetPage): void { if (p.state === 'ready') return; if (p.state === 'error') { p.state = 'queue'; p.error = undefined; p.data = null; } p.dropped = false; this.wanted.add(p); this.kick(); }
  /** The page came from somewhere else (a file, a page of the same upload). */
  put(p: NetPage, b: Blob): Promise<void> { return this.arrived(p, b); }

  private seq(): NetPage[][] {
    const n = this.pages.length, out = new Set<NetPage>(), few = this.host.ahead() === 'few'; const add = (p: NetPage | undefined): void => { if (p) out.add(p); };
    const i = this.cur; const ahead = (p: NetPage | undefined): void => { if (p && p.state !== 'error' && !p.dropped) add(p); };
    if (i !== null) { const cur = this.pages[i]; if (cur) { add(cur); ahead(this.pages[i + 1]); ahead(this.pages[i - 1]); } }
    for (const p of this.wanted) if (p.state !== 'error') add(p);
    if (i !== null) { for (let k = i + 2; k < (few ? Math.min(n, i + 5) : n); k++) ahead(this.pages[k]); if (!few) for (let k = i - 2; k >= 0; k--) ahead(this.pages[k]); }
    else for (let k = 0; k < this.first; k++) ahead(this.pages[k]);
    const left = [...out].filter((p) => p.state !== 'ready'), groups: NetPage[][] = []; for (let k = 0, size = i === null ? 3 : 1; k < left.length; k += size, size = Math.min(5, size + 1)) groups.push(left.slice(k, k + size));
    return groups;
  }
  private kick(): void { if (this.kicked || this.closed) return; this.kicked = true; queueMicrotask(() => { this.kicked = false; if (!this.closed) void this.go(++this.run); }); }
  private async go(run: number): Promise<void> {
    const groups = this.seq(); const keep = new Set(groups.slice(0, 3).flat());
    for (const [p, ac] of this.busy) if (!keep.has(p) && !this.wanted.has(p)) { this.busy.delete(p); p.state = 'queue'; ac.abort(); }
    // (One that does not answer holds nobody else up for long.)
    for (const g of groups) { let slow: ReturnType<typeof setTimeout> | undefined; await Promise.race([Promise.all(g.map((p) => this.load(p))), new Promise((ok) => { slow = setTimeout(ok, SLOW); })]); clearTimeout(slow); if (run !== this.run || this.closed) return; }
  }
  private loading = new WeakMap<NetPage, Promise<void>>();
  private load(p: NetPage): Promise<void> {
    if (p.state === 'ready') return Promise.resolve(); if (p.state === 'load') return this.loading.get(p) ?? Promise.resolve();
    // (Looked at again after it was lost: asked for once more.)
    const ac = new AbortController(); this.busy.set(p, ac); p.state = 'load'; p.error = undefined;
    const work = (async () => {
      try {
        const b = await this.host.get(p, ac.signal, (part) => { if (this.busy.get(p) === ac) this.tells.get(p)?.forEach((f) => f(part)); });
        if (this.busy.get(p) !== ac) return; await this.arrived(p, b);
      } catch (e) {
        if (this.busy.get(p) !== ac) return; this.busy.delete(p);
        if (ac.signal.aborted) { p.state = 'queue'; return; }
        p.state = 'error'; p.error = e instanceof PageError ? e : new PageError('source', String((e as Error)?.message ?? e)); this.wanted.delete(p);
        const w = this.waiters.get(p); this.waiters.delete(p); w?.forEach((x) => x.no(p.error)); this.host.settled?.(p);
      }
    })();
    this.loading.set(p, work); return work;
  }
  private async arrived(p: NetPage, b: Blob): Promise<void> {
    // (Its size from its header, before anyone sees it: nothing jumps when it is shown.)
    const head = await b.slice(0, 65536).arrayBuffer().then((x) => imageSize(new Uint8Array(x)), () => null);
    const s: { w: number; h: number } | null = head?.w || typeof Image !== 'function' ? head : await decodedSize(b);
    if (this.closed) return; this.busy.delete(p); this.wanted.delete(p);
    if (!s?.w && typeof Image === 'function') { p.state = 'error'; p.error = new PageError('unreadable'); p.anew = true; const w = this.waiters.get(p); this.waiters.delete(p); w?.forEach((x) => x.no(p.error)); this.host.settled?.(p); return; }
    if (s?.w) { p.width = s.w; p.height = s.h; } if (/gif/.test(b.type) && !/\.gif$/i.test(p.name)) p.name += '.gif';
    p.data = b; p.state = 'ready'; p.error = undefined; p.dropped = p.anew = false; this.tells.get(p)?.forEach((f) => f(1));
    const w = this.waiters.get(p); this.waiters.delete(p); w?.forEach((x) => x.ok(b)); this.host.settled?.(p);
  }
  /** Bytes held. */
  held(): number { let n = 0; for (const p of this.pages) n += p.data?.size ?? 0; return n; }
  drop(p: NetPage): void { if (p.state !== 'ready') return; p.data = null; p.state = 'queue'; p.dropped = true; }
  close(): void {
    this.closed = true; this.run++; for (const ac of this.busy.values()) ac.abort(); this.busy.clear();
    for (const l of this.waiters.values()) for (const x of l) x.no(new Error('released')); this.waiters.clear(); this.tells.clear(); this.wanted.clear();
    for (const p of this.pages) { p.data = null; p.state = 'queue'; }
  }
}

/** The chapters on the screen as one source for the viewer: the one before, the one read, the one after. */
export class RunSource implements PageSource {
  pages: NetPage[] = [];
  chapters = [];
  readonly lazy = true;
  list: ChapterPages[] = [];
  private urls = new Map<NetPage, string>();
  private keep: ReadonlySet<NetPage> | null = null;
  constructor(/** The most held in memory (bytes). */ private limit = 96e6) {}

  set(list: ChapterPages[]): void {
    this.list = list; this.pages = list.flatMap((c) => c.pages); this.pages.forEach((p, i) => { p.index = i; });
    const now = new Set(this.pages); for (const [p, u] of this.urls) if (!now.has(p)) { URL.revokeObjectURL(u); this.urls.delete(p); }
  }
  chapterOf(p: NetPage): ChapterPages | undefined { return this.list.find((c) => c.no === p.chapter); }
  async url(i: number): Promise<string> {
    const p = this.pages[i]; if (!p) throw new Error('released'); const b = await p.blob();
    const have = this.urls.get(p); if (have) return have; if (this.keep && !this.keep.has(p)) throw new Error('released');
    const u = URL.createObjectURL(b); this.urls.set(p, u); return u;
  }
  keepNear(keep: number[], radius: number): void {
    const near = new Set<NetPage>(); for (const k of keep) for (let i = k - radius; i <= k + radius; i++) if (this.pages[i]) near.add(this.pages[i]);
    // (Said for every frame of a scroll: the same pages again change nothing.)
    if (this.keep?.size === near.size && [...near].every((p) => this.keep!.has(p) && (p.state !== 'queue' || this.chapterOf(p)?.asked(p)))) return;
    this.keep = near; for (const [p, u] of this.urls) if (!near.has(p)) { URL.revokeObjectURL(u); this.urls.delete(p); }
    for (const c of this.list) c.near(new Set([...near].filter((p) => p.chapter === c.no)));
  }
  async size(i: number): Promise<{ w: number; h: number }> { const p = this.pages[i]; if (!p) throw new Error('released'); if (!(p.width && p.height)) await p.blob(); return { w: p.width ?? 0, h: p.height ?? 0 }; }
  retry(i: number): void { const p = this.pages[i]; if (p) this.chapterOf(p)?.again(p); }
  /** Before the reader's own «Try again»: the page comes from its site, also one that came and turned out to be no picture. */
  anew(i: number): void { const p = this.pages[i]; if (!p) return; p.anew = true; if (p.state !== 'ready') return; const u = this.urls.get(p); if (u) { URL.revokeObjectURL(u); this.urls.delete(p); } this.chapterOf(p)?.drop(p); }
  progress(i: number, tell: (part: number) => void): () => void { const p = this.pages[i]; return (p && this.chapterOf(p)?.tellOf(p, tell)) || (() => undefined); }
  /** Within the limit: the pages farthest from the one looked at are let go. */
  trim(at: number): void {
    let held = this.list.reduce((n, c) => n + c.held(), 0); if (held <= this.limit) return;
    for (const p of this.pages.filter((x) => x.data && !this.keep?.has(x)).sort((a, b) => Math.abs(b.index - at) - Math.abs(a.index - at))) { held -= p.data!.size; this.chapterOf(p)?.drop(p); if (held <= this.limit) return; }
  }
  held(): number { return this.list.reduce((n, c) => n + c.held(), 0); }
  liveUrls(): number { return this.urls.size; }
  dispose(): void { for (const u of this.urls.values()) URL.revokeObjectURL(u); this.urls.clear(); for (const c of this.list) c.close(); this.list = []; }
}
