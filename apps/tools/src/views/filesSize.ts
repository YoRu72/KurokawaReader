// Folder sizes on demand (Files): a folder's bytes, files and folders counted in the background — one listing at a time,
// the page free between them, Cancel at any moment, the progress told to whoever watches — and kept per folder until the
// folder's own date changes. Nothing here touches the disk but through `list`, which the page gives (the phone's plugin or
// the computer's shell); a folder whose listing fails is counted as «not all read», never as empty.
// Where there is a file index (views/filesIndex.ts), its numbers are laid in here and come first: no count is needed.
import type { Entry } from './files';
import type { Triple } from './filesIndex';

export interface SizeInfo { bytes: number; files: number; folders: number; /** The folder's date when counted. */ mtime: number; /** Folders that could not be read. */ unread: number; /** The index's number, and it may still change (its place is being looked at). */ about?: boolean }
export interface SizeProgress { bytes: number; files: number; folders: number; /** Folders still to list. */ waiting: number }
const KEY = 'kt.files.dirsizes'; const CAP = 400; const MAX_DEPTH = 48;
let memo: Map<string, SizeInfo> | null = null;
const table = (): Map<string, SizeInfo> => {
  if (memo) return memo; memo = new Map();
  try { for (const [p, v] of Object.entries(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, SizeInfo>)) if (v && typeof v.bytes === 'number') memo.set(p, v); } catch { /* none */ }
  return memo;
};
const keep = (): void => { const m = table(); while (m.size > CAP) m.delete(m.keys().next().value as string); try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(m))); } catch { /* none */ } };
// (The index's numbers, for this run: it is asked again each time a folder is shown.)
const indexed = new Map<string, SizeInfo>(); const INDEXED = 20_000;
/** The index's answer for the folders shown: laid in; answers the paths whose size reads differently now. */
export function putIndexed(rows: Pick<Entry, 'name' | 'path' | 'dir' | 'mtime'>[], sizes: Record<string, Triple>, sure: boolean): string[] {
  const out: string[] = [];
  for (const e of rows) {
    if (!e.dir) continue; const was = sizeOf(e.path, e.mtime); const n = Object.prototype.hasOwnProperty.call(sizes, e.name) ? sizes[e.name] : undefined;
    // (Not known to it — a place it leaves out —: what was counted by hand, if anything.)
    if (!Array.isArray(n)) { if (indexed.delete(e.path)) out.push(e.path); continue; }
    const now: SizeInfo = { bytes: n[0], files: n[1], folders: n[2], mtime: e.mtime, unread: 0, ...(sure ? {} : { about: true }) };
    indexed.delete(e.path); indexed.set(e.path, now);
    if (!was || was.bytes !== now.bytes || !!was.about !== !!now.about) out.push(e.path);
  }
  while (indexed.size > INDEXED) indexed.delete(indexed.keys().next().value as string);
  return out;
}
/** The index is off: only what was counted by hand is known. */
export const dropIndexed = (): void => { indexed.clear(); dropped++; };
let dropped = 0;
/** How often they were let go in this run: rows drawn before the last time show numbers no longer known. */
export const indexTurn = (): number => dropped;
/** What is known of a folder: counted before and its date unchanged (a date not known — 0 — accepts what was counted). */
export const sizeOf = (path: string, mtime: number): SizeInfo | null => { const k = indexed.get(path); if (k) return k; const c = table().get(path); return c && (mtime <= 0 || c.mtime === mtime || c.mtime <= 0) ? c : null; };
export const forgetSize = (path: string): void => { if (table().delete(path)) keep(); };

export interface SizeRun { path: string; progress: SizeProgress; done: Promise<SizeInfo | null>; cancel(): void }
const runs = new Map<string, { run: SizeRun; subs: Set<(p: SizeProgress, end?: SizeInfo | null) => void> }>();
/** Told of a folder's counting (each step, then its end: the result, or null when stopped); the returned function lets go. */
export function watchSize(path: string, fn: (p: SizeProgress, end?: SizeInfo | null) => void): () => void {
  const r = runs.get(path); if (!r) return () => undefined; r.subs.add(fn); fn(r.run.progress); return () => { r.subs.delete(fn); };
}
export const sizeRunning = (path: string): SizeRun | null => runs.get(path)?.run ?? null;
export const anySizeRunning = (): number => runs.size;

/** Starts counting `path` (one run per folder: asked again while it runs, the same run answers). `list`: a folder's entries. */
export function calcSize(path: string, mtime: number, list: (p: string) => Promise<Entry[]>): SizeRun {
  const live = runs.get(path); if (live) return live.run;
  let stop = false; const subs = new Set<(p: SizeProgress, end?: SizeInfo | null) => void>();
  const progress: SizeProgress = { bytes: 0, files: 0, folders: 0, waiting: 1 };
  let unread = 0; let last = 0;
  const tell = (force = false, end?: SizeInfo | null) => { const now = Date.now(); if (!force && now - last < 90) return; last = now; for (const f of [...subs]) f(progress, end); };
  const todo: [string, number][] = [[path, 0]];
  const run: SizeRun = { path, progress, cancel: () => { stop = true; }, done: Promise.resolve(null) };
  run.done = (async () => {
    try {
      while (todo.length && !stop) {
        const [dir, depth] = todo.pop()!; progress.waiting = todo.length + 1;
        let got: Entry[] = []; try { got = await list(dir); } catch { unread++; }
        for (const e of got) {
          if (e.dir) { progress.folders++; if (depth < MAX_DEPTH) todo.push([e.path, depth + 1]); else unread++; }
          else { progress.files++; progress.bytes += Math.max(0, e.size); }
        }
        progress.waiting = todo.length; tell();
        await new Promise((r) => setTimeout(r, 0));
      }
      if (stop) return null;
      const info: SizeInfo = { bytes: progress.bytes, files: progress.files, folders: progress.folders, mtime, unread };
      // (Counted now, file by file: newer than the index's until it is asked again.)
      indexed.delete(path); table().set(path, info); keep(); return info;
    } finally { const end = stop ? null : table().get(path) ?? null; tell(true, end); runs.delete(path); subs.clear(); }
  })();
  runs.set(path, { run, subs }); return run;
}
