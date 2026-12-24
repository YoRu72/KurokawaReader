// The file index, asked from the page (kt-core's fileindex/ask.rs answers, in the phone's library and in a computer's
// shell): what every folder holds, what takes the room, a file by its name. The answers come as one text read here — a
// folder's thousands of numbers cross the bridge in one piece. Where there is no index (switched off, no access yet, an
// app without the library, no folder chosen on a computer) every question answers null and the page does as it did.
import { ktPlugin } from '../native';

export interface IndexStatus {
  /** Not running, and why: the switch, the phone's access to all files, an app without the library, no folder chosen (a computer). */ off?: 'switch' | 'access' | 'absent' | 'none';
  open?: boolean; /** Being walked now: numbers may still grow. */ busy?: boolean; paused?: boolean; ready?: boolean; entries?: number; files?: number; folders?: number; fileBytes?: number;
}
/** What a folder holds, with everything in it: bytes, files, folders. */
export type Triple = [size: number, files: number, folders: number];
type Ask = (o: { what: string; args?: string; on?: boolean }) => Promise<{ text?: string }>;
const door = (): Ask | null => {
  const p = ktPlugin() as unknown as { filesIndex?: Ask } | null; if (p) return typeof p.filesIndex === 'function' ? (o) => p.filesIndex!(o) : null;
  const d = window.kurokawaTools as unknown as { filesIndex?: Ask } | undefined; return typeof d?.filesIndex === 'function' ? (o) => d.filesIndex!(o) : null;
};
const read = async <T extends object>(what: string, args: object, on?: boolean): Promise<T | null> => {
  const ask = door(); if (!ask) return null;
  try { const r = await ask({ what, args: JSON.stringify(args), ...(on === undefined ? {} : { on }) }); const v = r?.text ? (JSON.parse(r.text) as unknown) : null; return v && typeof v === 'object' ? (v as T) : null; } catch { return null; }
};
export const hasIndex = (): boolean => !!door();

let last: Promise<IndexStatus | null> | null = null; let at = 0;
/** The index opened (it looks over the storages again when the last look is old). Asked again at most twice a minute. */
export function openIndex(again = false): Promise<IndexStatus | null> {
  if (last && !again && Date.now() - at < 30_000) return last;
  at = Date.now(); return (last = read<IndexStatus>('open', {}));
}
const running = (s: IndexStatus | null): boolean => !!s && !s.off && s.open !== false;
/** One question; opened first when it is not, and once more when it was closed meanwhile (memory given back). */
export async function askIndex<T extends object>(what: string, args: object): Promise<T | null> {
  if (!running(await openIndex())) return null;
  const r = await read<T & { open?: boolean }>(what, args); if (!r || r.open !== false) return r;
  if (!running(await openIndex(true))) return null;
  const s = await read<T & { open?: boolean }>(what, args); return s && s.open !== false ? s : null;
}
export interface FolderSizes { /** False while the folder, or one in it, is still being looked at. */ sure: boolean; total: { size: number; files: number; folders: number }; /** Each folder in it, by its name. */ sizes: Record<string, Triple> }
export const indexStatus = (): Promise<IndexStatus | null> => askIndex<IndexStatus>('status', {});
/** What each folder of `dir` holds; null when the index does not know the place — none in it, and not `sure`, while it is
 *  still finding its way there. */
export async function folderSizes(dir: string): Promise<FolderSizes | null> {
  const r = await askIndex<FolderSizes & { known?: boolean }>('sizes', { dir }); if (r?.known && r.sizes) return r;
  return r && r.known === false && (await indexStatus())?.busy ? { sure: false, total: { size: 0, files: 0, folders: 0 }, sizes: {} } : null;
}
/** The phone's switch: off closes the index and deletes its file. Answers its state now. */
export async function switchIndex(on: boolean): Promise<IndexStatus | null> { at = Date.now(); return (last = read<IndexStatus>('set', {}, on)); }
