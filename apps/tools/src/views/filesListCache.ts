// The last listings of Files, kept for this run (pure; the page's part is in views/files.ts): a folder seen before is on
// the screen at once, asked for again behind it, and only what changed is drawn anew. Kept by place: the last twenty, and
// no more rows in all than a page should hold.
export interface Row { name: string; path: string; dir: boolean; size: number; mtime: number; ext?: string; hidden?: boolean; count?: number }

const PLACES = 20, ROWS = 60_000;
export class Listings<E extends Row> {
  private m = new Map<string, E[]>(); private held = 0;
  constructor(private places = PLACES, private rows = ROWS) {}
  /** A place's last listing (made the newest by being asked for), or null. */
  get(key: string): E[] | null { const v = this.m.get(key); if (!v) return null; this.m.delete(key); this.m.set(key, v); return v; }
  put(key: string, rows: E[]): void {
    this.drop(key); this.m.set(key, rows); this.held += rows.length;
    // (The oldest places go first; the one just seen stays, however big.)
    while (this.m.size > 1 && (this.m.size > this.places || this.held > this.rows)) this.drop(this.m.keys().next().value as string);
  }
  drop(key: string): void { const v = this.m.get(key); if (v) { this.held -= v.length; this.m.delete(key); } }
  get size(): number { return this.m.size; }
}

/** Whether two answers say the same of an item: what a row shows, and what it opens with. */
export const sameRow = (a: Row, b: Row): boolean => {
  if (a.name !== b.name || a.dir !== b.dir || a.mtime !== b.mtime || a.ext !== b.ext || !!a.hidden !== !!b.hidden || (!a.dir && a.size !== b.size)) return false;
  // (What some places add to a row — an app's package, its second line —, and a count the answer itself brings.)
  const x = a as unknown as Record<string, unknown>, y = b as unknown as Record<string, unknown>;
  if (b.count !== undefined && a.count !== b.count) return false;
  return x.sub === y.sub && x.pkg === y.pkg && x.special === y.special && (!(x.pkg || x.special) || a.size === b.size);
};
export interface Merged<E> { rows: E[]; /** Paths new in the answer. */ added: string[]; /** … no longer in it. */ gone: string[]; /** … whose facts differ. */ changed: string[] }
/** The answer `now` laid over what is shown: an item that is the same keeps its own object (its row, its count), the rest is told apart. */
export function mergeRows<E extends Row>(shown: E[], now: E[]): Merged<E> {
  const old = new Map(shown.map((e) => [e.path, e])); const added: string[] = [], changed: string[] = [];
  const rows = now.map((e) => {
    const o = old.get(e.path); if (!o) { added.push(e.path); return e; }
    old.delete(e.path); if (sameRow(o, e)) return o;
    changed.push(e.path); return e;
  });
  return { rows, added, gone: [...old.keys()], changed };
}
/** Whether two lists have the same items in the same places. */
export const sameOrder = (a: Row[], b: Row[]): boolean => a.length === b.length && a.every((e, i) => e.path === b[i].path);

export interface Listed<E> { exists: boolean; entries: E[]; /** There are more than these. */ truncated?: boolean; /** Where the next part begins. */ next?: number }
/** A folder's listing asked for in parts (a very big one): `ask(skip)` until it says there is no more, a part brings
 *  nothing new, or `most` items are there. `part` is told of what there is before each further part; false stops. */
export async function inParts<E extends Row>(ask: (skip: number) => Promise<Listed<E>>, part: (rows: E[]) => boolean, most = 200_000): Promise<Listed<E>> {
  const first = await ask(0); if (!first?.truncated || !Array.isArray(first.entries)) return first;
  const all = [...first.entries]; const have = new Set(all.map((e) => e.path)); let skip = first.next ?? all.length; let more = true;
  while (more && all.length < most) {
    if (!part(all)) return { exists: true, entries: all, truncated: true };
    const r = await ask(skip); const got = Array.isArray(r?.entries) ? r.entries : []; const n = all.length;
    for (const e of got) if (e && !have.has(e.path)) { have.add(e.path); all.push(e); }
    skip = r?.next ?? skip + got.length; more = !!r?.truncated && all.length > n;
    if (!more) return { exists: true, entries: all, truncated: !!r?.truncated };
  }
  return { exists: true, entries: all, truncated: more };
}
