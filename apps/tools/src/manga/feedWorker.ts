// The two long sums behind the page of a work, away from its thread: which entries of sixty extensions are this work
// (works.ts: with every answer all of them are weighed anew), and their lists laid beside each other as one table
// (chapters.ts). Built on its own as assets/mangafeed.js, see scripts/build.mjs; asked by feedLater.ts, which does the same
// on the page where there is no worker. It keeps what it was given of each work until it is told to let go, so nothing is
// sent twice; of what it was asked meanwhile it answers all at once.
import { buildChapters, type ChaptersIn, type ChapterTable, type SourceList } from './chapters';
import type { ChapterRow, Work, WorkFacts } from './types';
import { WorkPool, type HandLinks, type Maybe } from './works';

/** What is to be known of the entries: those of the work, and those that may be of it, with the key each stands under. */
export interface Seen { of: [string, string][]; maybe: Maybe[]; /** The work with all of them. Unset: as it was told last. */ work?: Work | null }
/** A list as it is sent: its chapters only the first time, afterwards the number they were given. */
export type Sent = Omit<SourceList, 'chapters'> & { n: number; c?: SourceList['chapters'] };
export type ToFeed =
  | { id: number; do: 'weigh'; n: number; facts: WorkFacts[]; hand?: HandLinks; keys: string[] }
  | { id: number; do: 'table'; n: number; lists: Sent[]; rest: Omit<ChaptersIn, 'lists'> }
  | { id: number; do: 'end' };
export type FromFeed =
  | { id: number; do: 'weigh'; n: number; seen: Seen }
  /** The table in pieces (`rows` first, then `volumes`), a frame's worth each; `head` comes with the last. */
  | { id: number; do: 'table'; n: number; rows?: ChapterRow[]; volumes?: ChapterRow[]; head?: Omit<ChapterTable, 'rows' | 'volumes'> }
  | { id: number; do: 'fault'; n: number };

/** What of all that was weighed concerns the work known by `keys`. */
export function seenOf(pool: WorkPool, keys: readonly string[]): Seen {
  const { of, maybe } = pool.out(), mine = new Set(keys.map((k) => of.get(k)).filter((k): k is string => !!k)), pairs = maybe.filter((m) => mine.has(m.a) || mine.has(m.b)), near = new Set([...mine, ...pairs.flatMap((m) => [m.a, m.b])]);
  return { of: [...of].filter(([, k]) => near.has(k)), maybe: pairs, work: pool.whole(keys[0]) ?? null };
}
/** Releases in one piece: so many the page takes in a few milliseconds. */
const PIECE = 400;
export function* pieces(rows: readonly ChapterRow[]): Generator<ChapterRow[]> {
  let l: ChapterRow[] = [], n = 0; for (const r of rows) { l.push(r); n += 1 + r.releases.length + (r.parts?.reduce((m, p) => m + 1 + p.releases.length, 0) ?? 0); if (n >= PIECE) { yield l; l = []; n = 0; } } if (l.length) yield l;
}

const me = globalThis as unknown as { importScripts?: unknown; onmessage: ((e: { data: ToFeed }) => void) | null; postMessage(m: FromFeed): void };
if (typeof document === 'undefined' && typeof me.importScripts === 'function') {
  interface Held { pool: WorkPool; keys: string[]; due: number; said: string; lists: Map<number, SourceList['chapters']>; table?: Extract<ToFeed, { do: 'table' }> } const held = new Map<number, Held>(); let on = false;
  const work = (): void => {
    on = false; for (const [id, h] of held) {
      if (h.due) { const n = h.due; h.due = 0; try { const seen = seenOf(h.pool, h.keys), said = JSON.stringify(seen.work); if (said === h.said) delete seen.work; h.said = said; me.postMessage({ id, do: 'weigh', n, seen }); } catch { me.postMessage({ id, do: 'fault', n }); } }
      const t = h.table; h.table = undefined; if (!t) continue;
      try { const { rows, volumes, ...head } = buildChapters({ ...t.rest, lists: t.lists.map(({ n, c: _, ...l }) => ({ ...l, chapters: h.lists.get(n)! })) }); for (const p of pieces(rows)) me.postMessage({ id, do: 'table', n: t.n, rows: p }); for (const p of pieces(volumes)) me.postMessage({ id, do: 'table', n: t.n, volumes: p }); me.postMessage({ id, do: 'table', n: t.n, head }); } catch { me.postMessage({ id, do: 'fault', n: t.n }); }
    }
  };
  me.onmessage = ({ data: m }) => {
    if (m.do === 'end') { held.delete(m.id); return; } let h = held.get(m.id); if (!h) held.set(m.id, (h = { pool: new WorkPool(), keys: [], due: 0, said: '', lists: new Map() }));
    if (m.do === 'weigh') { if (m.hand) h.pool.link(m.hand); h.pool.add(...m.facts); h.keys = m.keys; h.due = m.n; }
    else { for (const l of m.lists) if (l.c) h.lists.set(l.n, l.c); const used = new Set(m.lists.map((l) => l.n)); for (const n of h.lists.keys()) if (!used.has(n)) h.lists.delete(n); h.table = m; }
    // (All that has come by now is taken in first: ten answers at once are weighed once.)
    if (!on) { on = true; setTimeout(work, 0); }
  };
}
