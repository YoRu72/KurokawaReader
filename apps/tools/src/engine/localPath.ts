// Where a task's file is on the disk: its folder, then the file's path — which for a torrent of several files the
// engines (libtorrent, aria2) already begin with the torrent's own folder; older tasks without it get it added.
// None for a folder Android gives by its own address (content:).
import type { Task } from './types';

export function localPathOf(x: Task, index: number): string | undefined {
  // (AN3-E) A finished file the user moved into the folder layout: where it is now.
  const moved = relocatedMap()[`${x.id}:${index}`]; if (moved) return moved;
  const f = x.files.find((g) => g.index === index); if (!f || !x.dir || x.dir.startsWith('content:')) return undefined;
  const sep = x.dir.includes('\\') && !x.dir.includes('/') ? '\\' : '/';
  const rel = f.path.replace(/^[\\/]+/, '');
  // (A download placed by the folder layout — its own paths, the wrapper dropped — has no torrent folder to add.)
  const inFolder = x.kind === 'torrent' && x.files.length > 1 && !x.meta?.placePaths && !(rel.startsWith(`${x.name}/`) || rel.startsWith(`${x.name}\\`));
  return `${x.dir.replace(/[\\/]+$/, '')}${sep}${inFolder ? `${x.name}${sep}` : ''}${rel}`;
}
let rel: { at: number; m: Record<string, string> } = { at: 0, m: {} };
/** The moved files' map (read at most once a second). */
function relocatedMap(): Record<string, string> {
  if (Date.now() - rel.at < 1000) return rel.m;
  try { rel = { at: Date.now(), m: typeof localStorage !== 'undefined' ? (JSON.parse(localStorage.getItem('kt.dl.relocated') ?? '{}') as Record<string, string>) : {} }; } catch { rel = { at: Date.now(), m: {} }; }
  return rel.m;
}
/** Forget the read copy (after a move). */
export const relocatedChanged = (): void => { rel.at = 0; };
