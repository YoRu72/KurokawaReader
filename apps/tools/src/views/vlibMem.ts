// The player's memory (where each video was left, watched) kept in step with the files (LIB-20): a rename or a move
// carries it to the new path, a deletion lets it go — from the Videos library and from Files alike.
import { pk } from '../library/profiles';
import { memDropped, memRe, movedBy, type Mem } from './vlib';
import { pathMoved, playlists } from '../video/playlists';

const KEY = () => pk('kt.player.memory');
export const readMem = (): Record<string, Mem> => { try { return JSON.parse(localStorage.getItem(KEY()) ?? '{}') as Record<string, Mem>; } catch { return {}; } };
export const writeMem = (m: Record<string, Mem>): void => { try { localStorage.setItem(KEY(), JSON.stringify(m)); } catch { /* full */ } };
export const memoryMoved = (from: string, to: string): void => memoriesMoved([[from, to]]);
/** Many at once, each store read and written once: a folder is one pair, whatever is in it. */
export function memoriesMoved(pairs: [string, string][]): void {
  const ps = pairs.filter(([from, to]) => from && to && from !== to); if (!ps.length) return; const re = movedBy(ps);
  const m = readMem(); if (Object.keys(m).some((k) => re(k) !== k)) writeMem(memRe(m, re));
  // (A video's mark and its pins go with it too.)
  try { const mk = JSON.parse(localStorage.getItem('kt.videos.marks') ?? '{}') as Record<string, string>; const o: Record<string, string> = {}; for (const [k, v] of Object.entries(mk)) o[re(k)] = v; localStorage.setItem('kt.videos.marks', JSON.stringify(o)); } catch { /* none */ }
  try { const pn = JSON.parse(localStorage.getItem('kt.videos.pins') ?? '{}') as Record<string, string[]>; for (const k of Object.keys(pn)) pn[k] = pn[k].map(re); localStorage.setItem('kt.videos.pins', JSON.stringify(pn)); } catch { /* none */ }
  // (So do the playlists that hold it, and Shorts' loved and blocked ones: a playlist's item never points at nothing.)
  pathMoved(re);
  try { const raw = localStorage.getItem('kt.videos.shorts'); if (raw) { const st = JSON.parse(raw) as { loved?: string[]; blocked?: string[] }; for (const k of ['loved', 'blocked'] as const) if (Array.isArray(st[k])) st[k] = st[k]!.map(re); localStorage.setItem('kt.videos.shorts', JSON.stringify(st)); } } catch { /* none */ }
}
/** Every path something is remembered of: the memory, the marks, the pins, the playlists, Shorts' lists. */
export function keptPaths(): string[] {
  const out = new Set(Object.keys(readMem())); const add = (xs: unknown) => { if (Array.isArray(xs)) for (const x of xs) if (typeof x === 'string') out.add(x); };
  const read = (k: string): Record<string, unknown> => { try { return (JSON.parse(localStorage.getItem(k) ?? '{}') ?? {}) as Record<string, unknown>; } catch { return {}; } };
  add(Object.keys(read('kt.videos.marks'))); for (const l of Object.values(read('kt.videos.pins'))) add(l);
  const st = read('kt.videos.shorts'); add(st.loved); add(st.blocked); for (const p of playlists()) add(p.items.map((x) => x.path));
  return [...out];
}
export function memoryGone(paths: string[]): void { if (!paths.length) return; const m = readMem(); const n = memDropped(m, paths); if (Object.keys(n).length !== Object.keys(m).length) writeMem(n); }
