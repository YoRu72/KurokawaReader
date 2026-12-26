import { ChapterPages, fetchPicture, offline, PageError, RunSource, whyOf, type NetPage } from './chapterPages';
import { onwardAt, type Lacking } from './askFirst';
import type { ChapterTable } from './chapters';
import type { EngineError } from './engine';
import { provenWays } from './releaseOrder';
import { firstAhead, langsOf, lookAhead, onward, placesInOrder, waysToRead, type Around, type Change, type Hole, type Now, type Onward } from './nextUp';
import { langMatch } from './lang';
import type { Choice } from './releases';
import { offThere, pageThere, type Reached } from './samePage';
import type { ChapterKey, ChapterRow, Lang, Release } from './types';

export interface Piece { release: Release; places: Release['places']; at: number; srcs: string[]; lists: Map<number, Promise<string[]>>; fresh: Promise<void> | null }
export interface FileChapter { count: number; read: (i: number) => Promise<Blob>; releaseId?: string }
export interface RunChapter {
  no: number;
  row: ChapterRow; ways: Choice[]; way: Choice; wayAt: number;
  state: 'list' | 'ready' | 'failed'; why?: PageError;
  pieces: Piece[]; pages: ChapterPages | null; file: FileChapter | null;
  hole: Hole; passed: ChapterRow[]; change: Change;
  done: boolean; back?: boolean; swapping: boolean; stop: AbortController;
}
export interface RunHost {
  table(): Pick<ChapterTable, 'rows' | 'volumes'>;
  around(): Around;
  addresses(sourceId: string, url: string, signal: AbortSignal): Promise<string[]>;
  picture?: typeof fetchPicture;
  file?(row: ChapterRow, lang: Lang, ways: readonly Choice[]): Promise<FileChapter | null>;
  hold?(): boolean;
  ahead(): 'all' | 'few';
  run(): void;
  told(): void;
  came?(): void; turned?(): void;
  swapped(c: RunChapter, page: number, by: 'dead' | 'hand'): void;
  back?(p: NetPage): void;
  read(c: RunChapter, last: boolean): void;
  health?(sourceId: string, ok: boolean): void;
  listWait?: number;
}

const LIST_WAIT = 30_000, FIRST_PAGES = 2, SHOWN = 3; let numbers = 0;
const pause = (ms: number, signal: AbortSignal): Promise<void> => new Promise((ok, no) => { const t = setTimeout(ok, ms); signal.addEventListener('abort', () => { clearTimeout(t); no(new Error('aborted')); }, { once: true }); });
const RANK: PageError['why'][] = ['offline', 'needs-page', 'limited', 'silent', 'network', 'source', 'expired', 'unreadable', 'locked', 'gone'];
export const worse = (a: PageError | undefined, b: PageError): PageError => (a && RANK.indexOf(a.why) <= RANK.indexOf(b.why) ? a : b);
export function errorOf(e: unknown, sourceId?: string): PageError {
  if (e instanceof PageError) { if (sourceId && !e.detail.sourceId) e.detail.sourceId = sourceId; return e; }
  const x = e as Partial<EngineError>, why = x?.kind ? whyOf(x.kind) : 'network'; if (offline() && (why === 'network' || why === 'source')) return new PageError('offline'); return new PageError(why, x?.message, { sourceId, url: x?.detail?.url, retryAfter: x?.detail?.retryAfter, why: x?.detail?.why });
}

const led = (ways: readonly Choice[], way: Choice | undefined): Choice[] => { const from = new Set(way?.releases.every((r) => r.places.every((p) => p.doubt)) ? way.releases.flatMap((r) => r.places.map((p) => p.sourceId)) : []); return provenWays(ways, (p) => !p.doubt || from.has(p.sourceId)); };

export class ReadRun {
  readonly source: RunSource;
  chapters: RunChapter[] = [];
  cur: RunChapter | null = null;
  page = 0;
  prefer?: string;
  readonly waiting = new Map<string, { url?: string }>();
  private pending: Partial<Record<1 | -1, RunChapter>> = {};
  private want: 1 | -1 | 0 = 0;
  private closed = false;

  constructor(private host: RunHost, public lang: Lang, limit?: number) { this.source = new RunSource(limit); if (typeof window !== 'undefined') window.addEventListener('online', this.online); }
  private around(): Around { const a = this.host.around(); return { ...a, waiting: new Set([...(a.waiting ?? []), ...this.waiting.keys()]) }; }
  sourceOf(c: RunChapter): string | undefined { const p = c.pieces[0]; return p?.places[p.at]?.sourceId ?? c.way.releases[0]?.places[0]?.sourceId; }
  private nowOf(c: RunChapter): Now { return { key: c.row.key, lang: this.lang, groups: c.way.groups, edition: c.way.edition, sourceId: c.file ? undefined : this.sourceOf(c) }; }
  onward(c: RunChapter, dir: 1 | -1): Onward | Lacking { const at = this.host.hold?.() ? this.sourceOf(c) : undefined; return at ? onwardAt(this.host.table(), this.nowOf(c), at, this.around(), dir) : onward(this.host.table(), this.nowOf(c), this.around(), dir); }
  langsAfter(row: ChapterRow, c: RunChapter): ReturnType<typeof langsOf> { return langsOf(row, this.host.table().rows, this.nowOf(c), this.around()); }
  wait(dir: 1 | -1): RunChapter | undefined { return this.pending[dir]; }
  chapterAt(i: number): RunChapter | undefined { const p = this.source.pages[i]; return p && this.chapters.find((c) => c.no === p.chapter); }
  byNo(no: number): RunChapter | undefined { return this.chapters.find((c) => c.no === no); }
  get last(): RunChapter | undefined { return this.chapters[this.chapters.length - 1]; }
  indexOf(c: RunChapter, page: number): number { return c.pages?.pages[Math.max(0, Math.min(c.pages.pages.length - 1, page))]?.index ?? 0; }

  private make(row: ChapterRow, ways: Choice[], o: Partial<Pick<RunChapter, 'hole' | 'passed' | 'change' | 'no'>> = {}): RunChapter {
    ways = led(ways, ways[0]);
    return { no: o.no ?? ++numbers, row, ways, way: ways[0], wayAt: 0, state: 'list', pieces: [], pages: null, file: null, hole: o.hole ?? null, passed: o.passed ?? [], change: o.change ?? {}, done: false, swapping: false, stop: new AbortController() };
  }
  async open(row: ChapterRow, ways: Choice[], page: number | 'end' | Reached = 0): Promise<boolean> {
    for (const d of [1, -1] as const) this.drop(d); this.want = 0; this.unread = null; const c = this.make(row, ways); const old = this.chapters; this.opening?.stop.abort(); this.opening = c;
    await this.load(c); if (this.closed || this.opening !== c) return false; if (c.state !== 'ready') { this.opening = null; this.unread = c; return false; } this.unread = null;
    const n = c.pages!.pages.length, id = c.file?.releaseId ?? c.way.releases[0]?.id, at = page === 'end' ? n - 1 : typeof page === 'object' ? pageThere(page, n, id) : Math.max(0, Math.min(n - 1, page)), off = typeof page === 'object' ? offThere(page, n, id) : 0; c.pages!.look(at);
    if (off) { const p = c.pages!.pages[at]; if (!(p.width && p.height)) await Promise.race([p.blob().then(() => undefined, () => undefined), new Promise<void>((r) => { setTimeout(r, 4000); })]); if (this.closed || this.opening !== c) return false; this.off = p.width && p.height ? off : 0; } else this.off = 0;
    this.opening = null; this.chapters = [c]; this.source.set([c.pages!]); for (const x of old) this.shut(x); this.cur = c; this.page = at; this.host.run(); return true;
  }
  off = 0;
  opening: RunChapter | null = null;
  unread: RunChapter | null = null;
  private shut(c: RunChapter): void { c.stop.abort(); c.pages?.close(); }
  private drop(dir: 1 | -1): void { const c = this.pending[dir]; if (c) { this.shut(c); delete this.pending[dir]; } }

  private async load(c: RunChapter, file = true): Promise<void> {
    c.state = 'list'; c.why = undefined; const signal = c.stop.signal; const f = file ? await this.host.file?.(c.row, c.way.lang, c.ways).catch(() => null) : null; if (signal.aborted) return;
    if (f?.count) { c.file = f; const w = c.ways.find((x) => x.releases.some((r) => r.id === f.releaseId || r.places.some((p) => `${p.sourceId}|${p.url}` === f.releaseId))); if (w) c.way = w; this.fill(c, [Array.from({ length: f.count }, (_, i) => ({ name: `${i + 1}` }))]); return; }
    let why: PageError | undefined;
    for (let w = 0; w < c.ways.length; w++) {
      const pieces: Piece[] = []; let bad = false;
      for (const r of c.ways[w].releases) { try { pieces.push(await this.locate(c, r, signal)); } catch (e) { if (signal.aborted) return; why = worse(why, errorOf(e)); bad = true; break; } }
      if (!bad && pieces.length) { c.way = c.ways[w]; c.wayAt = w; c.pieces = pieces; this.fill(c, pieces.map((p) => p.srcs.map((_, i) => ({ name: `${i + 1}` })))); return; }
      if (why?.why === 'offline' && w > 1) break;
    }
    c.state = 'failed'; c.why = why ?? new PageError('gone');
  }
  private fill(c: RunChapter, pieces: { name: string }[][]): void {
    c.pages = new ChapterPages(c.no, { get: (p, signal, tell) => this.get(c, p, signal, tell), ahead: () => (c.file ? 'few' : this.host.ahead()), settled: (p) => this.settled(c, p) }, pieces); c.state = 'ready';
  }
  private async locate(c: RunChapter, release: Release, signal: AbortSignal): Promise<Piece> {
    const places = placesInOrder(release, { sourceId: this.prefer ?? (this.cur && this.cur !== c ? this.sourceOf(this.cur) : undefined) }, this.around()); let why: PageError | undefined; const piece: Piece = { release, places, at: 0, srcs: [], lists: new Map(), fresh: null };
    for (let i = 0; i < places.length; i++) { try { piece.srcs = await this.list(piece, i, signal); piece.at = i; return piece; } catch (e) { if (signal.aborted) throw e; why = worse(why, errorOf(e)); if (why.why === 'offline' && i > 1) break; } }
    throw why ?? new PageError('gone');
  }
  private list(piece: Piece, i: number, signal: AbortSignal, again = false): Promise<string[]> {
    const had = again ? undefined : piece.lists.get(i); if (had) return had; const at = piece.places[i];
    const run = (async () => {
      const ac = new AbortController(); let late = false; const t = setTimeout(() => { late = true; ac.abort(); }, this.host.listWait ?? LIST_WAIT); const stop = (): void => ac.abort(); signal.addEventListener('abort', stop);
      try {
        const never = new Promise<never>((_, no) => ac.signal.addEventListener('abort', () => no(new Error('aborted')), { once: true }));
        const l = await Promise.race([this.host.addresses(at.sourceId, at.url, ac.signal), never]); if (!l.length) throw new PageError('source', 'no pages', { sourceId: at.sourceId });
        this.waiting.delete(at.sourceId); this.host.health?.(at.sourceId, true); return l;
      } catch (e) {
        if (signal.aborted) throw e; const x = late ? new PageError(offline() ? 'offline' : 'silent', undefined, { sourceId: at.sourceId }) : errorOf(e, at.sourceId);
        if (x.why === 'needs-page') this.waiting.set(at.sourceId, { url: x.detail.url }); else if (x.why !== 'offline') this.host.health?.(at.sourceId, false); throw x;
      } finally { clearTimeout(t); signal.removeEventListener('abort', stop); }
    })();
    piece.lists.set(i, run); run.catch(() => { if (piece.lists.get(i) === run) piece.lists.delete(i); }); return run;
  }

  private async get(c: RunChapter, p: NetPage, signal: AbortSignal, tell: (part: number) => void): Promise<Blob> {
    if (c.file) return c.file.read(p.at); const piece = c.pieces[p.piece], tried = new Set<number>(), held = !!this.host.hold?.(); let why: PageError | undefined, mute = -1;
    for (;;) {
      let i = tried.has(piece.at) ? (held ? -1 : piece.places.findIndex((_, k) => !tried.has(k))) : piece.at, last = held || tried.size + 1 >= piece.places.length; if (i < 0) { if (mute < 0) throw why ?? new PageError('gone'); i = mute; mute = -1; last = true; } tried.add(i);
      try {
        const b = await this.from(piece, i, p, signal, tell, last);
        if (i !== piece.at) { const l = await piece.lists.get(i); if (l) { piece.at = i; piece.srcs = l; this.host.told(); } } return b;
      } catch (e) { if (signal.aborted) throw e; const x = errorOf(e, piece.places[i].sourceId); if (x.why === 'offline') throw x; if (x.why === 'silent' && !last && mute < 0) mute = i; if (x.why === 'needs-page') this.waiting.set(piece.places[i].sourceId, { url: x.detail.url }); why = worse(why, x); }
    }
  }
  private async from(piece: Piece, i: number, p: NetPage, signal: AbortSignal, tell: (part: number) => void, last = true): Promise<Blob> {
    let list = i === piece.at ? piece.srcs : await this.list(piece, i, signal);
    if (list.length !== piece.srcs.length) throw new PageError('gone', 'other pages', { sourceId: piece.places[i].sourceId });
    for (let turn = 0; ; turn++) {
      try { return await (this.host.picture ?? fetchPicture)(list[p.k], signal, tell, undefined, p.anew); }
      catch (e) {
        if (signal.aborted) throw e; const x = errorOf(e, piece.places[i].sourceId); if (turn || (x.why === 'silent' && !last) || x.why === 'offline' || x.why === 'needs-page' || x.why === 'locked' || x.why === 'unreadable') throw x;
        if (x.why === 'limited') await pause(Math.min(10, x.detail.retryAfter ?? 3) * 1000, signal);
        else {
          const old = list; if (i === piece.at) { if (piece.srcs === old) { piece.fresh ??= this.list(piece, i, signal, true).then((l) => { if (l.length === piece.srcs.length) piece.srcs = l; }).finally(() => { piece.fresh = null; }); await piece.fresh; } list = piece.srcs; } else list = await this.list(piece, i, signal, true);
          if (list.length <= p.k) throw x; await pause(300, signal);
        }
      }
    }
  }
  private lost = new WeakSet<NetPage>();
  private settled(c: RunChapter, p: NetPage): void {
    if (this.closed) return; const done = c.done; if (p.state === 'error') this.lost.add(p); else if (this.lost.has(p)) { this.lost.delete(p); this.host.back?.(p); }
    if (p.state === 'ready') this.source.trim(this.cur ? this.indexOf(this.cur, this.page) : p.index);
    if (c === this.cur) { if (p.state === 'error') this.rescue(c); if (p.at === this.page) this.finish(c, [p.at]); }
    if (this.host.came && p.state === 'ready' && c.done === done && (c === this.cur || p.at >= SHOWN)) this.host.came(); else this.host.told();
  }
  private rescue(c: RunChapter): void {
    if (this.host.hold?.()) return; const pages = c.pages?.pages ?? [], lost = pages.filter((p) => p.state === 'error'); if (c.swapping || c.file || !lost.length || lost.some((p) => p.error?.why === 'offline') || lost.length < Math.min(2, pages.length) || !lost.some((p) => Math.abs(p.at - this.page) <= 1)) return;
    const next = c.ways.filter((w) => w !== c.way).slice(Math.max(0, c.wayAt)); if (next.length) void this.swap(c, next, 'dead');
  }
  async swap(c: RunChapter, ways: Choice[], by: 'dead' | 'hand'): Promise<boolean> {
    if (c.swapping || !ways.length) return false; c.swapping = true; this.host.told();
    const n = this.make(c.row, ways, { no: c.no, hole: c.hole, passed: c.passed, change: c.change }); await this.load(n, false); c.swapping = false;
    const i = this.chapters.indexOf(c); if (this.closed || i < 0) { this.shut(n); return false; }
    if (n.state !== 'ready') { if (by === 'dead') c.wayAt = c.ways.length; this.host.told(); return false; }
    n.done = c.done; n.back = c.back; n.wayAt = by === 'dead' ? c.ways.indexOf(n.way) : 0; n.ways = by === 'dead' ? c.ways : ways;
    const was = c.pages!.pages.length, now = n.pages!.pages.length, at = c === this.cur ? this.page : 0; const page = was === now ? at : was < 2 ? 0 : Math.round((at / (was - 1)) * (now - 1));
    this.chapters[i] = n; if (this.cur === c) { this.cur = n; this.page = page; } this.shut(c); this.source.set(this.chapters.map((x) => x.pages!)); n.pages!.look(page);
    if (n === this.last) this.drop(1); this.host.swapped(n, page, by); return true;
  }

  seen(pages: readonly number[], kind: 'page' | 'before' | 'after' | 'between'): void {
    if (this.closed) return; if (kind === 'before') { void this.reach(-1); return; }
    this.past = kind === 'after' || kind === 'between'; if (kind === 'after') { void this.reach(1); return; } if (kind === 'between') { const last = this.chapters[this.chapters.length - 1]; if (last !== this.cur) this.ahead(last); return; } if (!pages.length) return;
    const list = pages.map((i) => this.source.pages[i]).filter(Boolean); const c = list.length ? this.byNo(list[0].chapter) : undefined; if (!c?.pages) return; const was = this.cur, done = c.done;
    if (c !== this.cur) { const back = this.cur && this.chapters.indexOf(c) < this.chapters.indexOf(this.cur); if (this.cur && !back) this.finish(this.cur, [this.page], true); this.cur?.pages?.rest(); this.cur = c; if (!back) this.want = 0; }
    this.page = Math.max(...list.map((p) => p.at)); if (c.back && this.page < c.pages.pages.length / 2) c.back = c.done = false; c.pages.look(list[0].at);
    if (lookAhead(this.page, c.pages.pages.length)) void this.reach(1); this.finish(c, list.map((p) => p.at)); this.rescue(c); if (c === was && c.done === done && this.host.turned) this.host.turned(); else this.host.told();
  }
  private finish(c: RunChapter, at: number[], over = false): void {
    const pages = c.pages!.pages, s = pages[pages.length - 1]?.state; if (c.done || !at.includes(pages.length - 1) || (over ? s === 'error' : s !== 'ready')) return; c.done = true; this.host.read(c, this.onward(c, 1).kind === 'end');
  }
  async reach(dir: 1 | -1): Promise<void> {
    const edge = dir > 0 ? this.last : this.chapters[0]; if (this.closed || !edge || this.pending[dir]) return;
    if (dir > 0 && edge !== this.cur && this.cur) { this.ahead(edge); return; }
    const o = this.onward(edge, dir); if (o.kind !== 'chapter') { this.host.told(); return; }
    const c = this.make(o.row, o.ways, { hole: o.hole, passed: o.passed, change: o.change }); this.pending[dir] = c; this.host.told(); await this.load(c);
    if (this.closed || this.pending[dir] !== c) return; if (c.state !== 'ready') { this.host.told(); return; }
    delete this.pending[dir]; c.change = this.changed(edge, c); if (dir > 0) this.chapters.push(c); else { this.chapters.unshift(c); c.done = c.back = true; for (const p of c.pages!.pages.slice(-2)) void p.blob().catch(() => undefined); }
    this.source.set(this.chapters.map((x) => x.pages!)); if (dir > 0) this.ahead(c); this.host.run(); if (dir === this.want) { this.want = 0; this.go?.(dir); }
  }
  private past = false;
  private ahead(next: RunChapter): void { const c = this.cur; if (!c?.pages || this.past || firstAhead(this.page, c.pages.pages.length)) next.pages?.start(this.past ? SHOWN : FIRST_PAGES); }
  private changed(a: RunChapter, b: RunChapter): Change {
    const from = this.sourceOf(a), to = this.sourceOf(b), has = [...b.row.releases, ...(b.row.parts ?? []).flatMap((p) => p.releases)].some((r) => langMatch(r.lang, this.lang) > 0 && r.places.some((p) => p.sourceId === from && (p.access ?? 'open') === 'open')); const { source: _s, ...rest } = b.change;
    return !b.file && !a.file && from && to && from !== to ? { ...rest, source: { from, to, lacks: !has } } : rest;
  }
  go?: (dir: 1 | -1) => void;
  step(dir: 1 | -1): void { const c = this.pending[dir]; if (c?.state === 'failed') return; this.want = dir; this.past ||= dir > 0; void this.reach(dir); }
  again(dir: 1 | -1): void { this.drop(dir); this.host.told(); void this.reach(dir); }
  grown(): void {
    for (const d of [1, -1] as const) {
      const c = this.pending[d], edge = d > 0 ? this.last : this.chapters[0]; if (c?.state !== 'failed' || !edge || langMatch(c.way.lang, this.lang) <= 0) continue;
      const places = (w: readonly Choice[]): string[] => w.flatMap((x) => x.releases.flatMap((r) => r.places.map((p) => `${p.sourceId}|${p.url}`))), had = new Set(places(c.ways)), o = this.onward(edge, d); if (o.kind === 'chapter' && places(o.ways).some((x) => !had.has(x))) this.again(d);
    }
  }
  async other(row: ChapterRow, ways: Choice[], dir: 1 | -1): Promise<void> {
    this.drop(dir); const edge = dir > 0 ? this.last : this.chapters[0]; if (!edge) return; const lang = langMatch(ways[0].lang, this.lang) > 0 ? {} : { lang: ways[0].lang }, c = this.make(row, ways, { change: lang }); this.pending[dir] = c; this.want = dir; this.host.told(); await this.load(c);
    if (this.closed || this.pending[dir] !== c) return; if (c.state !== 'ready') { this.host.told(); return; } delete this.pending[dir]; c.change = { ...this.changed(edge, c), ...lang };
    if (dir > 0) this.chapters.push(c); else this.chapters.unshift(c); this.source.set(this.chapters.map((x) => x.pages!)); c.pages!.start(FIRST_PAGES); this.host.run(); if (this.want === dir) { this.want = 0; this.go?.(dir); }
  }
  rethink(): void { for (const d of [1, -1] as const) if (this.pending[d]) { this.drop(d); void this.reach(d); } this.host.told(); }

  tidy(): boolean {
    const i = this.cur ? this.chapters.indexOf(this.cur) : -1; if (i < 0) return false; const keep = this.chapters.slice(Math.max(0, i - 1), i + 2); if (keep.length === this.chapters.length) return false;
    for (const c of this.chapters) if (!keep.includes(c)) this.shut(c); if (keep[keep.length - 1] !== this.last) this.drop(1); if (keep[0] !== this.chapters[0]) this.drop(-1); this.chapters = keep; this.source.set(keep.map((c) => c.pages!)); return true;
  }
  retryLost(): NetPage[] { const out: NetPage[] = []; for (const c of this.chapters) for (const p of c.pages?.pages ?? []) if (p.state === 'error') { c.pages!.again(p); out.push(p); } for (const d of [1, -1] as const) if (this.pending[d]?.state === 'failed') this.again(d); return out; }
  onlineAgain?: () => void;
  private online = (): void => { this.retryLost(); this.onlineAgain?.(); };
  waysOf(c: RunChapter, lang = this.lang): Choice[] { return led(waysToRead(c.row, this.host.table().rows, { ...this.nowOf(c), lang }, this.around()), c.way); }
  row(key: ChapterKey): ChapterRow | undefined { const t = this.host.table(); return t.rows.find((r) => r.key === key) ?? t.volumes.find((r) => r.key === key); }
  dispose(): void { this.closed = true; if (typeof window !== 'undefined') window.removeEventListener('online', this.online); for (const d of [1, -1] as const) this.drop(d); this.opening?.stop.abort(); for (const c of this.chapters) this.shut(c); this.source.dispose(); }
}
