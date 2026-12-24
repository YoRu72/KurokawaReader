// «Remove the ones whose files are gone»: where to look for each finished download. A torrent is looked for by its own
// files where they are now (placed by the folder layout, its wrapper folder dropped, or moved into it later), not by
// «folder/torrent name»: a placed batch never had that folder, and was taken off the list with its episodes there.
import type { Task } from '../engine/types';
import { localPathOf } from '../engine/localPath';

/** The paths to look for: any one there, the download is still there. `name`: its file's name (a file download). */
export function presencePaths(x: Task, name: string): string[] {
  if (x.kind === 'torrent' && x.files?.length) {
    const wanted = x.files.filter((f) => f.priority > 0);
    const ps = (wanted.length ? wanted : x.files).map((f) => localPathOf(x, f.index)).filter((p): p is string => !!p);
    if (ps.length) return ps;
  }
  // (A video goes by its title: the file itself — its ending, its list's folder — is in its files. Looked for by the title
  // alone, every finished video counted as gone.)
  const v = x.kind === 'video' && x.files?.[0]?.path ? localPathOf(x, x.files[0].index) : undefined; if (v) return [v];
  return [`${(x.dir ?? '').replace(/[\\/]$/, '')}/${name}`];
}
/** For each list of paths (asked of the disk in one go, `there` in the same order): whether none of them is there. */
export function goneOf(lists: string[][], there: boolean[]): boolean[] {
  let k = 0;
  return lists.map((ps) => { const any = ps.some((_, j) => there[k + j]); k += ps.length; return !any; });
}
