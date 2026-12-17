// The player's memory (where each video was left, watched) kept in step with the files (LIB-20): a rename or a move
// carries it to the new path, a deletion lets it go — from the Videos library and from Files alike.
import { pk } from '../library/profiles';
import { memMoved, memDropped, under, type Mem } from './vlib';
import { pathMoved } from '../video/playlists';

const KEY = () => pk('kt.player.memory');
export const readMem = (): Record<string, Mem> => { try { return JSON.parse(localStorage.getItem(KEY()) ?? '{}') as Record<string, Mem>; } catch { return {}; } };
export const writeMem = (m: Record<string, Mem>): void => { try { localStorage.setItem(KEY(), JSON.stringify(m)); } catch { /* full */ } };
export function memoryMoved(from: string, to: string): void {
  if (!from || !to || from === to) return; const m = readMem(); const n = memMoved(m, from, to); if (JSON.stringify(n) !== JSON.stringify(m)) writeMem(n);
  // (A video's mark and its pins go with it too.)
  const re = (p: string) => (p === from ? to : under(p, from) ? to + p.slice(from.length) : p);
  try { const mk = JSON.parse(localStorage.getItem('kt.videos.marks') ?? '{}') as Record<string, string>; const o: Record<string, string> = {}; for (const [k, v] of Object.entries(mk)) o[re(k)] = v; localStorage.setItem('kt.videos.marks', JSON.stringify(o)); } catch { /* none */ }
  try { const pn = JSON.parse(localStorage.getItem('kt.videos.pins') ?? '{}') as Record<string, string[]>; for (const k of Object.keys(pn)) pn[k] = pn[k].map(re); localStorage.setItem('kt.videos.pins', JSON.stringify(pn)); } catch { /* none */ }
  // (So do the playlists that hold it, and Shorts' loved and blocked ones: a playlist's item never points at nothing.)
  pathMoved(re);
  try { const raw = localStorage.getItem('kt.videos.shorts'); if (raw) { const st = JSON.parse(raw) as { loved?: string[]; blocked?: string[] }; for (const k of ['loved', 'blocked'] as const) if (Array.isArray(st[k])) st[k] = st[k]!.map(re); localStorage.setItem('kt.videos.shorts', JSON.stringify(st)); } } catch { /* none */ }
}
export function memoryGone(paths: string[]): void { if (!paths.length) return; const m = readMem(); const n = memDropped(m, paths); if (Object.keys(n).length !== Object.keys(m).length) writeMem(n); }
