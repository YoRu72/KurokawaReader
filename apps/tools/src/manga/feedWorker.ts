import { buildChapters, type ChaptersIn, type ChapterTable, type SourceList } from './chapters';
import type { ChapterRow, Work, WorkFacts } from './types';
import { WorkPool, type HandLinks, type Maybe } from './works';

export interface Seen { of: [string, string][]; maybe: Maybe[]; work?: Work | null }
export type Sent = Omit<SourceList, 'chapters'> & { n: number; c?: SourceList['chapters'] };
export type ToFeed =
  | { id: number; do: 'weigh'; n: number; facts: WorkFacts[]; hand?: HandLinks; keys: string[] }
  | { id: number; do: 'table'; n: number; lists: Sent[]; rest: Omit<ChaptersIn, 'lists'> }
  | { id: number; do: 'end' };
export type FromFeed =
  | { id: number; do: 'weigh'; n: number; seen: Seen }
  | { id: number; do: 'table'; n: number; rows?: ChapterRow[]; volumes?: ChapterRow[]; head?: Omit<ChapterTable, 'rows' | 'volumes'> }
  | { id: number; do: 'fault'; n: number };

export function seenOf(pool: WorkPool, keys: readonly string[]): Seen {
  const { of, maybe } = pool.out(), mine = new Set(keys.map((k) => of.get(k)).filter((k): k is string => !!k)), pairs = maybe.filter((m) => mine.has(m.a) || mine.has(m.b)), near = new Set([...mine, ...pairs.flatMap((m) => [m.a, m.b])]);
  return { of: [...of].filter(([, k]) => near.has(k)), maybe: pairs, work: pool.whole(keys[0]) ?? null };
}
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
    if (!on) { on = true; setTimeout(work, 0); }
  };
}
