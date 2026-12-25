// Which chapter comes after the one that was finished: from the chapters the library knows of the work, else from the
// list of the extension it was read in (one question to one site). The language read in goes on; extras are passed over.
import { buildChapters, oneshot } from './chapters';
import type { MangaEngine } from './engine';
import type { HistChapter } from './history';
import { keep, type Keep } from './keep';
import { knownOf, readsIn, toKnown, type KnownChapter } from './known';
import { few } from './partFind';
import { partOfRef, partsKnown, workOfRef } from './partPlace';
import { listsShown } from './policy';
import type { ChapterKey, Work } from './types';

/** The next of a list in reading order; undefined: the chapter itself is not in it; null: nothing after it. */
export function nextIn(known: readonly KnownChapter[], after: Pick<HistChapter, 'k' | 'n' | 'l'>): ChapterKey | null | undefined {
  const list = inOrder(known);
  let i = list.findIndex((c) => c.k === after.k || c.p?.includes(after.k)); if (i < 0 && after.n !== undefined) i = list.findIndex((c) => c.n === after.n && !c.a); if (i < 0) return undefined;
  // (One part of a chapter leads on to its next part.)
  const parts = list[i].p, at = parts?.indexOf(after.k) ?? -1; if (at >= 0 && at + 1 < parts!.length) return parts![at + 1];
  // (An extra read last leads on to the next extra or chapter alike. After a file of several chapters come those behind
  // its last; and one of them that is there on its own is read rather than the file.)
  // (A list that counts another way is gone on with in itself, and never led into.)
  const extra = !!list[i].x, done = packOf(list[i].k), rest = list.slice(i + 1).filter((c) => c.a === list[i].a), held = (p: Pack, c: KnownChapter): boolean => c.n !== undefined && inside(p, c);
  for (const c of rest) {
    if (!readsIn(c.l, after.l) || (c.x && !extra) || (done && held(done, c))) continue; const p = packOf(c.k);
    if (p && (held(p, list[i]) || rest.some((x) => x.n === p.from && inside(p, x) && readsIn(x.l, after.l) && !x.x))) continue; return c.k;
  }
  return null;
}
/** In reading order, however the kept list was joined together: volumes that count for themselves one after another, a
 *  file of several chapters before the first of them, what has no number where it stood. */
function inOrder(list: readonly KnownChapter[]): KnownChapter[] {
  const scope = (k: ChapterKey): string | undefined => /^(?:x:)?v([^/]+)\//.exec(k)?.[1], restarts = list.some((c) => !c.a && scope(c.k) !== undefined); let last = [0, -Infinity, -Infinity];
  const at = list.map((c) => { const p = packOf(c.k), n = c.n ?? (p ? p.from - 0.001 : undefined); if (n === undefined) return last; const v = scope(c.k), no = v === undefined ? (restarts ? Infinity : 0) : parseFloat(v); return (last = [c.a ?? 0, Number.isNaN(no) ? Infinity : no, n]); });
  const by = (a: number, b: number): number => (a === b ? 0 : a < b ? -1 : 1); return list.map((c, i) => ({ c, i })).sort((x, y) => { const a = at[x.i], b = at[y.i]; return by(a[0], b[0]) || by(a[1], b[1]) || by(a[2], b[2]) || x.i - y.i; }).map((x) => x.c);
}
interface Pack { from: number; to: number; /** 'v3/' where the volumes count for themselves. */ of: string }
const packOf = (k: ChapterKey): Pack | null => { const m = /^x:(v[^/]+\/)?(\d+)-(\d+)$/.exec(k); return m && Number(m[3]) > Number(m[2]) ? { of: m[1] ?? '', from: Number(m[2]), to: Number(m[3]) } : null; };
const inside = (p: Pack, c: KnownChapter): boolean => c.n! >= p.from && Math.floor(c.n!) <= p.to && (/^(v[^/]+\/)n:/.exec(c.k)?.[1] ?? '') === p.of;
/** `null`: there is none yet. `undefined`: it could not be found out (no extension answered). */
export async function chapterAfter(x: { keys: readonly string[]; work: Work; last: HistChapter }, o: { engine?: MangaEngine | null; keep?: Keep; signal?: AbortSignal } = {}): Promise<ChapterKey | null | undefined> {
  let known: ChapterKey | null | undefined; for (const key of x.keys) { const n = nextIn(await knownOf(key, o.keep ?? keep()), x.last); if (n) return n; if (n === null) known = null; }
  // (The library may not have looked for a while: the extension is asked before «none yet» is said.)
  const id = x.last.r.split('|', 1)[0]; const refs = x.work.sourceRefs.filter((r) => r.sourceId === id); if (!o.engine || !refs.length) return known;
  try {
    // (In parts, each an entry of its own: a few at a time, and one that does not answer takes nothing from the others.)
    const got = await few(refs, 3, async (r) => ({ sourceId: id, edition: r.edition, ...partOfRef(r), ...(x.last.l ? { lang: x.last.l } : {}), ...(r.title ? { title: r.title } : {}), chapters: await o.engine!.chapters(id, r.url, o.signal, workOfRef(r)) }), () => !!o.signal?.aborted); const lists = got.flatMap((g) => (g && 'ok' in g ? [g.ok] : [])); if (!lists.length || o.signal?.aborted) return known;
    const t = buildChapters({ lists: listsShown(x.work, lists), resets: x.work.resetsPerVolume, oneshot: oneshot(x.work), parts: partsKnown(x.work) }); const n = nextIn(toKnown(t.rows, t.volumes, 0), x.last); return n === undefined || (n === null && lists.length < refs.length) ? known : n;
  } catch { return known; }
}
