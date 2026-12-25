// The work a chapter is read from and its chapters, for the reader: what the page it was opened from has already (given with
// `give`, so nothing is asked twice), else what is kept; then the extensions are asked, and their answers come in while one
// reads. Without the engine (no connection, nothing installed) what is kept or on the device is enough.
import { engineNow, feedFor, type ChapterFeed, type Feed, type FeedOpts } from './chapterFeed';
import type { ChapterTable } from './chapters';
import type { Iconed } from './iconKept';
import { keptRows, withKept } from './lastPlaces';
import { addEntries, fullWork, splitWorks, unlinkWorks } from './library';
import { chapterShown } from './policy';
import type { ChapterRow, Release, Work, WorkFacts } from './types';
import { keysOf } from './works';

export interface Face extends Iconed { id: string; name: string; lang?: string; home?: string }
export interface Given { work: Work; facts?: readonly WorkFacts[]; table?: ChapterTable; sources?: readonly Face[]; /** Every extension has been asked, or enough of them: the reader need not ask again. */ done?: boolean; /** Those who were not (chapterFeed.ts Feed). */ rest?: number; others?: number }
const given = new Map<string, Given>();
/** What the page of a work knows, handed to the reader it opens. */
export function give(g: Given): void { for (const k of keysOf(g.work)) given.set(k, g); if (given.size > 60) for (const k of [...given.keys()].slice(0, 30)) given.delete(k); }

export class ReadTable {
  work: Work | null = null; table: ChapterTable = { rows: [], volumes: [], resets: false }; faces = new Map<string, Face>(); /** Nothing more is coming by itself. */ done = false; /** So many were not asked: in his languages, and in those he does not read. */ rest = 0; others = 0; error: unknown; /** Not one extension could be reached: that nobody has the chapter is not known. */ unheard = false;
  private feed: ChapterFeed | null = null; private mine: FeedOpts | undefined; private stop = new AbortController(); private subs = new Set<() => void>();
  constructor(private key: string, private o: { wide?: boolean; /** The reader is on the screen. */ there?: () => boolean; /** He is asked where a chapter is read from, and has not said it yet. */ asks?: () => boolean } = {}) {}
  on(f: () => void): () => void { this.subs.add(f); return () => { this.subs.delete(f); }; }
  private tell(): void { if (!this.stop.signal.aborted) for (const f of [...this.subs]) f(); }

  async start(): Promise<void> {
    const g = given.get(this.key); let work: Work | null = g?.work ?? (await fullWork(this.key)); if (g?.table) this.table = g.table; for (const f of g?.sources ?? []) this.faces.set(f.id, f);
    if (!work) {
      const asked = import('./workLoad').then((m) => m.loadWork(this.key, (l) => { if (!work) { work = l.work; this.begin(work, l.facts); } }, { signal: this.stop.signal })).catch((e: unknown) => { if (!work) this.error = e; });
      const mine = await this.fromDevice(); await (mine ? Promise.race([asked, new Promise((r) => setTimeout(r, 3000))]) : asked); if (work || this.stop.signal.aborted) return;
      if (mine) { work = mine; this.error = undefined; this.begin(work); } else { this.done = true; this.tell(); } return;
    }
    if (this.stop.signal.aborted) return; if (g?.done && g.table?.rows.length) { this.work = work; this.done = true; this.rest = g.rest ?? 0; this.others = g.others ?? 0; this.tell(); return; } this.begin(work, g?.facts);
  }
  private begin(work: Work, facts?: readonly WorkFacts[]): void {
    this.work = work; void this.kept(); const engine = engineNow(); if (!engine) { this.done = true; this.tell(); return; }
    // (With a chapter to read already, nobody waits for the rest: but he does who is to choose between them.)
    this.mine = { engine, work, ...(facts?.length ? { facts } : {}), wide: this.o.wide, there: this.o.there, on: (f) => this.take(f), need: () => (this.table.rows.length && !this.o.asks?.() ? 2 : 1) }; this.feed = feedFor(this.mine);
    // (A chapter is opened: the extensions are looked through, also where the page of the work does not do that by itself.)
    const f = this.feed; f.start().then(() => { if (!this.stop.signal.aborted) f.seek(); }, (e: unknown) => { this.error = e; this.done = true; this.tell(); }); this.tell();
  }
  private take(f: Feed): void {
    for (const s of f.sources) this.faces.set(s.source.id, { id: s.source.id, name: s.source.name, lang: s.source.lang, home: s.source.home, pkg: s.source.pkg, version: s.source.version, ...(s.source.icon ? { icon: s.source.icon } : {}) });
    // (A list that has nothing yet does not take away what was handed over.)
    if (f.table.rows.length || f.table.volumes.length || f.done) if (f.table.rows.length >= this.table.rows.length || f.done) this.table = withKept(f.table, this.extra); const all = f.sources.filter((s) => !s.off); this.unheard = all.length > 0 && all.every((s) => s.state === 'failed' || s.state === 'resting'); this.done = f.done; this.rest = f.rest; this.others = f.others; this.tell();
  }
  /** A work that is neither in the library nor known to anybody who answers now (no connection): what its downloads say of it. */
  private async fromDevice(): Promise<Work | null> {
    try {
      const { jobShown, mangaJobs, startJobs } = await import('./jobs'); await startJobs(); const j = mangaJobs().find((x) => x.workKey === this.key && x.stage === 'ready' && jobShown(x)); if (!j) return null;
      const { bareWork } = await import('./coverOf'); return { synopses: [], editions: [], ...bareWork(j.workKey, j.workTitle, { ...j.work, ...(j.cover ? { cover: j.cover } : {}) }) } as unknown as Work;
    } catch { return null; }
  }
  /** Chapters on the device that no list names (their extension is gone, nobody has answered yet). */
  private extra: ChapterRow[] = [];
  private async kept(): Promise<void> {
    try {
      const { jobsOf, startJobs } = await import('./jobs'); await startJobs(); const w = this.work; if (!w || this.stop.signal.aborted) return;
      this.extra = keptRows(jobsOf(w).filter((j) => chapterShown(w, j.info.title)));
      if (this.extra.length) { this.table = withKept(this.table, this.extra); this.tell(); }
    } catch { /* no downloads here */ }
  }
  /** «Not this manga»: an extension's entry is another work, for good. Its chapters go; what is given back undoes it. */
  notThis(sourceId: string, url: string): () => void {
    const w = this.work!, at = `src:${sourceId}|${url}`, was = this.table, ref = w.sourceRefs.find((r) => r.sourceId === sourceId && r.url === url); splitWorks(w.key, at); void addEntries(w.key, [], [`${sourceId}|${url}`]);
    this.table = { ...was, rows: without(was.rows, sourceId, url), volumes: without(was.volumes, sourceId, url) }; this.feed?.dropEntry(sourceId, url); this.tell();
    return () => { unlinkWorks(w.key, at); if (ref) void addEntries(w.key, [ref]); if (this.feed) this.feed.undone(sourceId, url); else { this.table = was; this.tell(); } };
  }
  /** A chapter nobody has so far: those not asked yet are, and when there are none all of them once more. */
  again(): void { this.more((f) => { if (f.now().rest) f.askTheRest(); else f.again(); }); }
  /** Those who were not asked by themselves, by his tap. */
  askRest(): void { this.more((f) => f.askTheRest()); }
  /** (What was handed over done has no lists of its own yet.) */
  private more(ask: (f: ChapterFeed) => void): void {
    this.done = false; if (this.feed) { ask(this.feed); return; } if (this.work) this.begin(this.work, given.get(this.key)?.facts); const f = this.feed as ChapterFeed | null;
    if (f) void f.start().then(() => { if (!this.stop.signal.aborted) ask(f); }, () => undefined); else { this.done = true; this.tell(); }
  }
  row(key: string): ChapterRow | undefined { return this.table.rows.find((r) => r.key === key) ?? this.table.volumes.find((r) => r.key === key) ?? this.table.rows.find((r) => r.parts?.some((p) => p.key === key)); }
  dispose(): void { this.stop.abort(); this.feed?.leaveOn(this.mine); this.subs.clear(); }
}
/** The chapters without what an entry of an extension has of them; those nobody else has go. */
function without(rows: readonly ChapterRow[], sourceId: string, url: string): ChapterRow[] {
  const left = (rs: readonly Release[]): Release[] => rs.flatMap((r) => { const places = r.places.filter((p) => p.sourceId !== sourceId || p.doubt !== url); return !places.length ? [] : places.length === r.places.length ? [r] : [{ ...r, id: `${places[0].sourceId}|${places[0].url}`, places }]; });
  return rows.flatMap((r) => { const releases = left(r.releases), parts = r.parts?.map((p) => ({ ...p, releases: left(p.releases) })).filter((p) => p.releases.length); return !releases.length && !parts?.length ? [] : [{ ...r, releases, ...(parts?.length ? { parts } : { parts: undefined }) }]; });
}
