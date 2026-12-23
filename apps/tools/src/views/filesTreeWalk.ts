// Two folders compared with all that is in them (pure; the page is views/filesTree.ts). The rules of the walk — each pair
// of folders both sides have is compared by name, size and date; a link is never entered; a folder only one side has is
// told once, as a whole — are adapted from RustyFiles' crates/rf-core/src/treecompare.rs, Copyright (c) 2026 Özer Güzel
// (gelenmedya), MIT License (the licence's words: apps/tools/NOTICE.md); written anew in TypeScript.
export interface Item { name: string; path: string; dir: boolean; size: number; mtime: number; link?: boolean }
export type Mark = /** Only on the left, only on the right. */ 'left' | 'right' | /** Another size or kind, no side newer. */ 'diff' | /** The left one, the right one is newer. */ 'leftNew' | 'rightNew';
export interface Diff { /** The folder it lies in, under both roots ('' at their top). */ dir: string; name: string; mark: Mark; left?: Item; right?: Item }
export interface WalkEnd { same: number; diffs: number; folders: number; unread: { side: 'left' | 'right'; path: string }[]; cut: boolean; full: boolean }
const DEEP = 256;
const join = (d: string, n: string): string => (d ? `${d}/${n}` : n);
/** Two dates within two seconds are one: a memory card keeps them no finer. */
export const sameTime = (a: number, b: number): boolean => !a || !b || Math.abs(a - b) <= 2000;
export function markOf(l: Item, r: Item): Mark | null {
  if (l.dir !== r.dir) return 'diff'; if (l.dir) return null;
  if (sameTime(l.mtime, r.mtime)) return l.size === r.size ? null : 'diff';
  // (The same size at another date: a copy that lost its date. Told as newer or older, as a person would ask.)
  return l.mtime > r.mtime ? 'leftNew' : 'rightNew';
}
/** One pair of folders: what differs in it, and the folders both have, still to be walked. */
export function comparePair(dir: string, left: Item[], right: Item[]): { diffs: Diff[]; both: { name: string; l: Item; r: Item }[]; same: number } {
  const key = (n: string) => n.normalize('NFC').toLowerCase(); const R = new Map(right.map((e) => [key(e.name), e])); const diffs: Diff[] = []; const both: { name: string; l: Item; r: Item }[] = []; let same = 0;
  for (const l of left) {
    const r = R.get(key(l.name)); if (!r) { diffs.push({ dir, name: l.name, mark: 'left', left: l }); continue; }
    R.delete(key(l.name)); const m = markOf(l, r); if (m) diffs.push({ dir, name: l.name, mark: m, left: l, right: r }); else if (l.dir) { if (!l.link && !r.link) both.push({ name: l.name, l, r }); } else same++;
  }
  for (const r of R.values()) diffs.push({ dir, name: r.name, mark: 'right', right: r });
  return { diffs, both, same };
}
/** Walks both trees side by side. `list` answers a folder's items or null when it cannot be read; `on` hears what is found
 *  as it is found; `stop` ends it. `most`: the differences kept at most. */
export async function walkTrees(a: string, b: string, list: (path: string) => Promise<Item[] | null>, on: (d: Diff[], at: string) => void, stop: () => boolean, most = 5000): Promise<WalkEnd> {
  const end: WalkEnd = { same: 0, diffs: 0, folders: 0, unread: [], cut: false, full: false }; const todo: { dir: string; l: string; r: string; deep: number }[] = [{ dir: '', l: a, r: b, deep: 0 }];
  while (todo.length) {
    if (stop()) { end.cut = true; return end; } const it = todo.pop()!;
    const [L, R] = await Promise.all([list(it.l).catch(() => null), list(it.r).catch(() => null)]); if (stop()) { end.cut = true; return end; } end.folders++;
    // (A folder that cannot be read on one side is said so: its things are not «missing» there.)
    if (!L) end.unread.push({ side: 'left', path: it.l }); if (!R) end.unread.push({ side: 'right', path: it.r }); if (!L || !R) continue;
    const c = comparePair(it.dir, L, R); end.same += c.same; end.diffs += c.diffs.length; on(c.diffs, it.dir); if (end.diffs >= most) { end.full = true; return end; }
    if (it.deep < DEEP) for (const x of c.both.sort((p, q) => (p.name < q.name ? 1 : -1))) todo.push({ dir: join(it.dir, x.name), l: x.l.path, r: x.r.path, deep: it.deep + 1 });
  }
  return end;
}
/** What copying `what` the other way asks for: each folder there, with what goes into it. */
export function copyPlan(diffs: Diff[], to: 'left' | 'right', root: string): { dest: string; paths: string[]; bytes: number }[] {
  const by = new Map<string, { paths: string[]; bytes: number }>();
  for (const d of diffs) { const it = to === 'right' ? d.left : d.right; if (!it) continue; const dest = d.dir ? `${root.replace(/\/+$/, '')}/${d.dir}` : root; const g = by.get(dest) ?? by.set(dest, { paths: [], bytes: 0 }).get(dest)!; g.paths.push(it.path); g.bytes += it.dir ? 0 : Math.max(0, it.size); }
  return [...by].map(([dest, g]) => ({ dest, ...g }));
}
