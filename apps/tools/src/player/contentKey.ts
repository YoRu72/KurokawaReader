// A video known by what it is, not by where it lies: its exact size in bytes and its length. The player's memory is kept
// under a file's path (prefs.ts); when that path is new, these rules find the record of the same file under its old one,
// so a video moved or renamed by a cable, a computer or another file manager keeps its place, watched mark and bookmarks.
//   · a match: the same size, and a length within two seconds (readers of one file differ a little); of several the
//     closest, and none when two are as close;
//   · the old file gone: the record moves. Still there: the new one is a copy, both are left alone. Not to be told (its
//     memory card out, no permission): the record is copied and the old one kept;
//   · a length nobody here can read (a computer without ffprobe): the same size and the same file name, one record only.
// Pure (tests/keepplace.cjs): what a storage says comes in through `Look`; the phone's and the computer's side, and the
// writing, are followFile.ts.
//
// The key (size and length, the tolerance, the closest length) follows REX Player's utils/media/PlaybackStateKeys.kt,
// Copyright its authors, Apache License 2.0 (see NOTICE.md); written anew here, over a memory that stays kept by path.
import { baseOf, jobMoved, movedBy, under, type Mem } from '../views/vlib';

export type Mems = Record<string, Mem>;
/** `duration` in milliseconds as the library has it; 0: not known. */
export type Video = { path: string; size: number; duration: number };
/** Whether a file is there: null when it cannot be told. */
export type There = boolean | null;
export type Pair = [from: string, to: string];
export interface Look { /** Seconds; 0 when nothing here can read it. */ length(path: string): Promise<number>; stat(path: string): Promise<{ there: There; size?: number }> }

/** Seconds. */
export const LENGTH_TOLERANCE = 2;
/** Two lengths closer to each other than this are the same length (seconds). */
const SAME_LENGTH = 0.1;
const AT_ONCE = 4;

/** A path on the device — not a stream, an online episode, a network place or an address. */
export const isLocalPath = (k: string | undefined): k is string => !!k && /^(\/|[A-Za-z]:[\\/]|\\\\)/.test(k);
const eachOf = async <T>(xs: T[], n: number, f: (x: T, i: number) => Promise<void>): Promise<void> => { let i = 0; await Promise.all(Array.from({ length: Math.min(n, xs.length) }, async () => { while (i < xs.length) { const k = i++; await f(xs[k], k); } })); };

/** The records of files on the device whose size is known, by that size. */
export function bySize(mem: Mems): Map<number, string[]> {
  const out = new Map<number, string[]>();
  for (const [k, m] of Object.entries(mem)) if (m.size && isLocalPath(k)) { const l = out.get(m.size); if (l) l.push(k); else out.set(m.size, [k]); }
  return out;
}
/** Of the records of one size, the one of the video at `path`, `seconds` long (0: not known); null for none or a tie. */
export function pickMatch(mem: Mems, keys: string[], seconds: number, path: string): string | null {
  const near = seconds > 0 ? keys.filter((k) => mem[k].duration > 0).map((k) => ({ k, off: Math.abs(mem[k].duration - seconds) })).filter((x) => x.off <= LENGTH_TOLERANCE).sort((a, b) => a.off - b.off) : [];
  if (near.length) return near.length > 1 && near[1].off - near[0].off < SAME_LENGTH ? null : near[0].k;
  const named = keys.filter((k) => !(seconds > 0 && mem[k].duration > 0) && baseOf(k) === baseOf(path));
  return named.length === 1 ? named[0] : null;
}
/** What a storage's «not there» is worth: gone only when the storage itself is there and can be read. */
export function thereOf(path: string, exists: boolean | undefined, roots: { path: string; readable?: boolean }[]): There {
  if (exists !== false) return exists ?? null;
  return roots.some((r) => r.readable !== false && under(path, r.path)) ? false : null;
}
/** The size put in the records of before it was kept, for the files in this list; true when one was. */
export function fillSizes(mem: Mems, vids: Video[]): boolean {
  let any = false; for (const v of vids) { const m = mem[v.path]; if (m && !m.size && v.size > 0) { m.size = v.size; any = true; } } return any;
}
/** The videos without a record whose record is under another path: to move there, or to copy. `skip`: a video whose
 *  record the reader took away himself. Only a video with a record of its very size is looked at on the storage. */
export async function lookUp(mem: Mems, vids: Video[], look: Look, skip: (path: string) => boolean = () => false): Promise<{ move: Pair[]; copy: Pair[] }> {
  const out: { move: Pair[]; copy: Pair[] } = { move: [], copy: [] }; const sized = bySize(mem); if (!sized.size) return out;
  const todo = vids.map((v) => ({ v, keys: mem[v.path] || !v.size ? [] : (sized.get(v.size) ?? []).filter((k) => mem[k].given !== v.path) })).filter((x) => x.keys.length && !skip(x.v.path));
  const seen = new Map<string, Promise<There>>(); const there = (p: string) => { let r = seen.get(p); if (!r) { r = look.stat(p).then((s) => s.there); seen.set(p, r); } return r; };
  const found: ({ key: string; gone: boolean } | null)[] = [];
  await eachOf(todo, AT_ONCE, async ({ v, keys }, i) => {
    // (All of them still there: a copy whichever it is — said before the file's length is read for nothing.)
    const at = new Map(await Promise.all(keys.map(async (k) => [k, await there(k)] as const))); if (![...at.values()].some((x) => x !== true)) return;
    const key = pickMatch(mem, keys, v.duration > 0 ? v.duration / 1000 : await look.length(v.path), v.path);
    // (The new file itself must be there: a phone's media index may still list one that is not.)
    if (key && at.get(key) !== true && (await there(v.path)) === true) found[i] = { key, gone: at.get(key) === false };
  });
  const used = new Set<string>();
  todo.forEach(({ v }, i) => { const f = found[i]; if (!f || used.has(f.key)) return; used.add(f.key); (f.gone ? out.move : out.copy).push([f.key, v.path]); });
  return out;
}
/** The records copied to their new paths; the old one kept, and noted as given there (once is enough: a record the
 *  reader then removes does not come back). */
export function copied(mem: Mems, pairs: Pair[]): Mems {
  const out = { ...mem }; for (const [from, to] of pairs) { if (!mem[from] || mem[to]) continue; const { given: _g, ...m } = mem[from]; void _g; out[to] = m; out[from] = { ...mem[from], given: to }; } return out;
}

/* ---------- a move job's end (views/files.ts, by way of views/filesQueue.ts) ---------- */
export type JobEnd = { status: string; placed?: Record<string, string>; remaining?: string[] };
/** What the end of a move tells: the chosen files and folders that arrived whole, and those to be looked at. */
export function jobPairs(paths: string[], e: JobEnd, dest: string): { arrived: Pair[]; ask: string[] } {
  const all = paths.length ? paths : [...Object.keys(e.placed ?? {}), ...(e.remaining ?? [])];
  const arrived = e.placed || e.remaining ? jobMoved(all, e, dest) : []; const did = new Set(arrived.map(([p]) => p));
  return { arrived, ask: all.filter((p) => !did.has(p)) };
}
/** Of the things a move did not carry whole — a folder stopped half way, one with a file skipped —, the files that did
 *  arrive: gone from where they were and there, of the same size, where the job was putting them. `kept`: the paths
 *  something is remembered of. */
export async function halfMoved(ask: string[], dest: string, kept: string[], mem: Mems, look: Look): Promise<Pair[]> {
  if (!dest || !ask.length) return [];
  const sep = dest.includes('\\') && !dest.includes('/') ? '\\' : '/'; const into = dest.replace(/[\\/]+$/, ''); const out: Pair[] = [];
  const re = movedBy(ask.map((p): Pair => [p, `${into}${sep}${baseOf(p)}`])); const todo = kept.map((k): Pair => [k, re(k)]).filter(([from, to]) => from !== to);
  await eachOf(todo, AT_ONCE, async ([from, to]) => {
    if ((await look.stat(from)).there !== false) return; const s = await look.stat(to);
    if (s.there === true && (!mem[from]?.size || !s.size || mem[from].size === s.size)) out.push([from, to]);
  });
  return out;
}
