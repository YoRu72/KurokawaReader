// The work a chapter is read from and its chapters, for the reader: what the page it was opened from has already (given with
// `give`, so nothing is asked twice), else what is kept; then the extensions are asked, and their answers come in while one
// reads. Without the engine (no connection, nothing installed) what is kept or on the device is enough.
import { ChapterFeed, engineNow, type Feed } from './chapterFeed';
import type { ChapterTable } from './chapters';
import { fullWork } from './library';
import type { ChapterRow, Work, WorkFacts } from './types';
import { keysOf } from './works';

export interface Face { id: string; name: string; icon?: string; lang?: string; home?: string }
export interface Given { work: Work; facts?: readonly WorkFacts[]; table?: ChapterTable; sources?: readonly Face[]; /** Every extension has been asked: the reader need not ask again. */ done?: boolean }
const given = new Map<string, Given>();
/** What the page of a work knows, handed to the reader it opens. */
export function give(g: Given): void { for (const k of keysOf(g.work)) given.set(k, g); if (given.size > 60) for (const k of [...given.keys()].slice(0, 30)) given.delete(k); }

export class ReadTable {
  work: Work | null = null; table: ChapterTable = { rows: [], volumes: [], resets: false }; faces = new Map<string, Face>(); /** Nothing more is coming. */ done = false; error: unknown;
  private feed: ChapterFeed | null = null; private stop = new AbortController(); private subs = new Set<() => void>();
  constructor(private key: string, private o: { wide?: boolean } = {}) {}
  on(f: () => void): () => void { this.subs.add(f); return () => { this.subs.delete(f); }; }
  private tell(): void { if (!this.stop.signal.aborted) for (const f of [...this.subs]) f(); }

  async start(): Promise<void> {
    const g = given.get(this.key); let work: Work | null = g?.work ?? (await fullWork(this.key)); if (g?.table) this.table = g.table; for (const f of g?.sources ?? []) this.faces.set(f.id, f);
    if (!work) { try { const { loadWork } = await import('./workLoad'); await loadWork(this.key, (l) => { if (!work) { work = l.work; this.begin(work, l.facts); } }, { signal: this.stop.signal }); } catch (e) { this.error = e; } if (!work) { this.done = true; this.tell(); } return; }
    if (this.stop.signal.aborted) return; if (g?.done && g.table?.rows.length) { this.work = work; this.done = true; this.tell(); return; } this.begin(work, g?.facts);
  }
  private begin(work: Work, facts?: readonly WorkFacts[]): void {
    this.work = work; void this.kept(); const engine = engineNow(); if (!engine) { this.done = true; this.tell(); return; }
    this.feed = new ChapterFeed({ engine, work, ...(facts?.length ? { facts } : {}), wide: this.o.wide, on: (f) => this.take(f) });
    this.feed.start().catch((e: unknown) => { this.error = e; this.done = true; this.tell(); }); this.tell();
  }
  private take(f: Feed): void {
    for (const s of f.sources) this.faces.set(s.source.id, { id: s.source.id, name: s.source.name, lang: s.source.lang, home: s.source.home, ...(s.source.icon ? { icon: s.source.icon } : {}) });
    // (A list that has nothing yet does not take away what was handed over.)
    if (f.table.rows.length || f.table.volumes.length || f.done) if (f.table.rows.length >= this.table.rows.length || f.done) this.table = withKept(f.table, this.extra); this.done = f.done; this.tell();
  }
  /** Chapters on the device that no list names (their extension is gone, nobody has answered yet). */
  private extra: ChapterRow[] = [];
  private async kept(): Promise<void> {
    try {
      const { jobsOf, startJobs } = await import('./jobs'); await startJobs(); const w = this.work; if (!w || this.stop.signal.aborted) return;
      this.extra = jobsOf(w).filter((j) => j.stage === 'ready').map((j, i): ChapterRow => ({ key: j.chapterKey, number: j.info.number, ...(j.info.part ? { part: j.info.part } : {}), ...(j.info.volume ? { volume: j.info.volume } : {}), ...(j.info.title ? { title: j.info.title } : {}), releases: [{ ...j.release, access: 'open' }], order: j.info.number ?? 1e6 + i }));
      if (this.extra.length) { this.table = withKept(this.table, this.extra); this.tell(); }
    } catch { /* no downloads here */ }
  }
  /** Every extension asked once more. */
  again(): void { this.done = false; this.feed?.again(); }
  row(key: string): ChapterRow | undefined { return this.table.rows.find((r) => r.key === key) ?? this.table.volumes.find((r) => r.key === key) ?? this.table.rows.find((r) => r.parts?.some((p) => p.key === key)); }
  dispose(): void { this.stop.abort(); this.feed?.stop(); this.subs.clear(); }
}
/** … and those the lists call locked or gone by now: what is on the device is open. */
export function withKept(t: ChapterTable, extra: readonly ChapterRow[]): ChapterTable {
  if (!extra.length) return t; const mine = new Map(extra.map((r) => [r.key, r])), has = new Set([...t.rows, ...t.volumes].map((r) => r.key)), add = extra.filter((r) => !has.has(r.key) && !r.key.includes('#'));
  let changed = false; const open = (r: ChapterRow): ChapterRow => { const k = mine.get(r.key)?.releases[0]; if (!k || r.releases.some((x) => x.access === 'open' && x.lang === k.lang)) return r; changed = true; return { ...r, releases: [...r.releases.filter((x) => x.id !== k.id), k] }; };
  const rows = t.rows.map(open), volumes = t.volumes.map(open); if (!add.length && !changed) return t;
  return { ...t, volumes, rows: [...rows, ...add].sort((a, b) => a.order - b.order || (a.number ?? 0) - (b.number ?? 0)) };
}
