// A video's place, watched mark, bookmarks, pins and playlist entries follow its file wherever it goes: after a move in
// Files, in the background once the Videos library is read, and just before a video plays. The rules are contentKey.ts
// (how a file is known again), the stores views/vlibMem.ts. Nothing here in Incognito, nor for a video another app
// handed in when the library keeps nothing of those (as prefs.ts remember()).
import { ktPlugin } from '../native';
import { getSettings } from '../settings';
import { libPrefs, marks } from '../views/vlib';
import { keptPaths, memoriesMoved, readMem, writeMem } from '../views/vlibMem';
import { copied, fillSizes, halfMoved, isLocalPath, jobPairs, lookUp, thereOf, type JobEnd, type Look, type Pair, type Video } from './contentKey';
import { sizes } from './prefs';
import { keysOf, type PlayerSource } from './source';

type Root = { path: string; readable?: boolean };
type Fx = { filesStat?(o: { path: string; shallow?: boolean }): Promise<{ exists?: boolean; dir?: boolean; size?: number }>; filesRoots?(): Promise<{ roots: Root[] }> };
/** How long a video about to play waits for its old place (a slow drive never holds it up). */
const WAIT_MS = 1500;
/** A queue's files looked at ahead of their turn, at most. */
const AHEAD = 500;

/** The storage as it is now: asked once per file, the storages themselves only when a file is not there. */
function storage(): Look {
  const fx = (ktPlugin() ?? window.kurokawaTools ?? {}) as unknown as Fx; let roots: Promise<Root[]> | null = null;
  const rootsNow = () => (roots ??= fx.filesRoots ? fx.filesRoots().then((r) => r.roots ?? [], () => []) : Promise.resolve([]));
  return {
    stat: async (path) => { const s = await fx.filesStat?.({ path, shallow: true }).catch(() => null); if (!s) return { there: null }; return { there: thereOf(path, s.exists, s.exists === false ? await rootsNow() : []), ...(s.exists && !s.dir ? { size: s.size } : {}) }; },
    length: async (path) => (await import('../views/videosLocal').then((v) => v.probe(path)).catch(() => null))?.duration ?? 0,
  };
}
/** The records of these videos found under older paths and brought over; the paths that have one now. */
async function find(vids: Video[], look = storage()): Promise<string[]> {
  const mk = marks(); const r = await lookUp(readMem(), vids, look, (p) => p in mk);
  // (What was played or moved meanwhile stands.)
  const now = readMem(); const still = ([from, to]: Pair) => !!now[from] && !now[to]; const move = r.move.filter(still), copy = r.copy.filter(still);
  if (copy.length) writeMem(copied(now, copy)); memoriesMoved(move);
  return [...move, ...copy].map(([, to]) => to);
}

let last: Promise<unknown> = Promise.resolve();
/** The library read: its sizes kept for the records, those of before filled in, and videos moved since found again.
 *  Resolves to the paths whose record came over, for the list to show. */
export function afterLibrary(vids: Video[]): Promise<string[]> {
  const run = last.then(async () => {
    for (const v of vids) if (v.size > 0) sizes.set(v.path, v.size);
    if (getSettings().incognito) return [];
    const m = readMem(); if (fillSizes(m, vids)) writeMem(m); return find(vids);
  });
  last = run.catch(() => undefined); return run;
}

/** A video about to play, here or in another player: its size kept for its record; without a record, the one of the
 *  same file under its old path brought over first. Its queue's other files after it, in the background. */
export async function beforePlay(src: PlayerSource): Promise<void> {
  if (getSettings().incognito || (src.forCaller && !libPrefs().historyExternal)) return;
  const look = storage();
  const follow = async (xs: PlayerSource[]): Promise<void> => {
    // (The memory read once: a queue has hundreds.)
    const vids: Video[] = []; const mem = readMem(); const has = (x: PlayerSource) => { const k = keysOf(x); return !!(mem[k.key] ?? (k.altKey ? mem[k.altKey] : undefined) ?? mem[k.urlKey]); };
    for (let i = 0; i < xs.length; i += 8) await Promise.all(xs.slice(i, i + 8).map(async (x) => {
      const path = x.localPath!; if (x !== src && sizes.has(path)) { if (!has(x)) vids.push({ path, size: sizes.get(path)!, duration: 0 }); return; }
      const s = await look.stat(path); if (!s.size) return; sizes.set(path, s.size); if (!has(x)) vids.push({ path, size: s.size, duration: 0 });
    }));
    if (vids.length) await find(vids, look);
  };
  const local = (x: PlayerSource) => isLocalPath(x.localPath);
  if (local(src)) await Promise.race([follow([src]).catch(() => undefined), new Promise((r) => setTimeout(r, WAIT_MS))]);
  const rest = (src.playlist ?? []).filter((x) => local(x) && x.localPath !== src.localPath).slice(0, AHEAD);
  if (rest.length) void follow(rest).catch(() => undefined);
}

/** A move of Files ended — done, or stopped half way —: what arrived is followed; the rest keeps its old path. */
export async function moveEnded(e: JobEnd, paths: string[], dest: string): Promise<void> {
  const { arrived, ask } = jobPairs(paths, e, dest); const kept = ask.length ? keptPaths().filter(isLocalPath) : [];
  memoriesMoved([...arrived, ...(await halfMoved(ask.filter(isLocalPath), isLocalPath(dest) ? dest : '', kept, readMem(), storage()))]);
}
/** Files renamed together (views/filesBatchUi.ts): old path → new. */
export const renamed = (moved: Iterable<Pair>): void => memoriesMoved([...moved].filter(([from, to]) => isLocalPath(from) && isLocalPath(to)));
