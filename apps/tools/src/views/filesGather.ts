// The Files clipboard and its questions (pure): copying in one folder and then another gathers both until they are pasted;
// what a paste would run into — a name already there — found before it starts, one line each; and which finished
// changes can be taken back, and how.
import { dirOfPath } from './filesPath';

const nameOf = (p: string): string => p.replace(/\/+$/, '').split('/').pop() ?? p;

export interface Clip { op: 'copy' | 'move'; paths: string[]; busy?: string; /** Pasted once already: the next copy starts anew. */ used?: boolean }
/** What a new copy or cut makes of the clipboard: added to the same kind not pasted yet, else in its place. A folder already
 *  on it covers what lies inside. */
export function gather(now: Clip | null, op: 'copy' | 'move', paths: string[]): Clip {
  if (!now || now.op !== op || now.busy || now.used || now.paths.some(foreign) !== paths.some(foreign)) return { op, paths: [...new Set(paths)] };
  const all = [...new Set([...now.paths, ...paths])]; const set = new Set(all); return { op, paths: all.filter((p) => !insideAny(p, set)) };
}
/** A place of another kind (an archive's entry, a network's): never mixed with the phone's own files on one clipboard. */
const foreign = (p: string): boolean => /^[a-z]+:\/\//.test(p);
const insideAny = (p: string, set: Set<string>): boolean => { let d = p; for (;;) { const i = d.lastIndexOf('/'); if (i <= 0) return false; d = d.slice(0, i); if (set.has(d)) return true; } };

export interface Item { name: string; path: string; dir: boolean; size: number; mtime: number }
export interface Clash { from: Item; to: Item; /** Two folders: joined, not one in place of the other. */ merge: boolean }
/** The names a paste of `items` finds taken in the folder listed. An item pasted where it already is makes a copy beside
 *  itself: no question. */
export function clashes(items: Item[], dest: string, there: Item[], sameCase = false): Clash[] {
  const key = (n: string) => (sameCase ? n : n.toLowerCase()); const have = new Map(there.map((e) => [key(e.name), e])); const out: Clash[] = []; const told = new Set<string>();
  for (const it of items) { const old = have.get(key(it.name)); if (!old || told.has(old.path) || dirOfPath(it.path) === dest) continue; told.add(old.path); out.push({ from: it, to: old, merge: it.dir && old.dir }); }
  return out;
}
export type Answer = 'keep' | 'replace' | 'skip';
/** Which of two files is newer, a card reader's two seconds aside. */
export const newer = (a: Item, b: Item): 'from' | 'to' | 'same' => (Math.abs(a.mtime - b.mtime) <= 2000 ? 'same' : a.mtime > b.mtime ? 'from' : 'to');
/** The answers «only what is newer» gives: a newer file takes the older one's place, the rest stay. */
export const newerOnly = (list: Clash[]): Answer[] => list.map((c) => (c.merge ? 'replace' : newer(c.from, c.to) === 'from' ? 'replace' : 'skip'));

/** What takes a finished move back: each folder things came from, with what goes back to it. Items asked about on the way
 *  (their names had been taken) are left out: what stands there now may not be them. */
export function moveBack(paths: string[], dest: string, remaining: string[], asked: Set<string>): { dir: string; paths: string[] }[] {
  const left = new Set(remaining); const by = new Map<string, string[]>();
  for (const p of paths) { const name = nameOf(p); if (left.has(p) || asked.has(name)) continue; const d = dirOfPath(p); if (d === dest) continue; const a = by.get(d); const now = `${dest === '/' ? '' : dest}/${name}`; if (a) a.push(now); else by.set(d, [now]); }
  return [...by].map(([dir, ps]) => ({ dir, paths: ps }));
}

/** What a clipboard filled in several folders holds under a name it already holds: put in one folder, the later ones would
 *  run into the first — which is not «what was there» and is never replaced by them. */
export function namesakes(paths: string[]): string[] { const seen = new Set<string>(); return paths.filter((p) => { const k = nameOf(p).toLowerCase(); if (seen.has(k)) return true; seen.add(k); return false; }); }
/** What was answered before a paste began: the same for all, «only over what is older», or one by one. `twins`: `namesakes`. */
export interface Plan { twins?: string[]; all?: Answer; newer?: boolean; /** By the path of the one in the way. */ each?: Record<string, Answer> }
/** The answer the plan holds for one name the job runs into — a folder's own answer goes for what lies in it —, or null:
 *  asked then. */
export function planned(plan: Plan | undefined, q: { from?: string; to?: string; mtime?: number; existingMtime?: number }): Answer | null {
  if (!plan) return null; if (q.from && plan.twins?.some((x) => q.from === x || q.from!.startsWith(`${x}/`))) return 'keep'; if (plan.all) return plan.all; if (plan.newer) return (q.mtime ?? 0) - (q.existingMtime ?? 0) > 2000 ? 'replace' : 'skip';
  let p = q.to ?? ''; while (p) { const a = plan.each?.[p]; if (a) return a; const i = p.lastIndexOf('/'); p = i > 0 ? p.slice(0, i) : ''; } return null;
}
/** Which of the things sent the job was at when it ran into a name: that name is not told as «its own» afterwards. */
export const sentBy = (paths: string[], from: string): string => { const p = paths.find((x) => from === x || from.startsWith(`${x.replace(/\/+$/, '')}/`)); return p ? nameOf(p) : ''; };
/** The folders the clipboard was filled in. */
export const clipFolders = (paths: string[]): string[] => [...new Set(paths.map(dirOfPath))];
