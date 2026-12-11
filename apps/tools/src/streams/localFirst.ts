// A stream already among the downloads: the task fetching the same torrent (its hash, and its file when the stream
// names one — a task added through debrid keeps the hash too) or the same address. The list tags such a row
// (queued, downloading 42 %, downloaded) and a finished one is played from the disk before anything is asked of a
// service or a peer. Pure. Ported from Harbor's lib/download/downloads-store.ts (completedTorrentDownloadFor) and
// lib/streams/resolve.ts (a completed local download first), MIT.
import type { Task } from '../engine/types';
import { epDl, type EpDl } from '../downloads/epDlState';

type Stream = { infoHash?: string; fileIdx?: number; url?: string };
type Hint = { season?: number | null; episode?: number | null };
const hashOf = (x: Task): string => (x.infoHash ?? x.meta?.hash ?? /btih:([a-f0-9]{40})/i.exec(x.source.magnet ?? '')?.[1] ?? '').toLowerCase();
/** Whether the task holds this file of the torrent: its own file index, or the file chosen in it. */
const holdsFile = (x: Task, fileIdx: number): boolean => x.meta?.fileIdx === fileIdx || (x.meta?.fileIdx === undefined && !x.meta?.debrid && x.files.some((f) => f.index === fileIdx && f.priority > 0));
const RANK: Record<string, number> = { done: 0, downloading: 1, queued: 2, paused: 3, failed: 9, none: 9 };

/** The task of a stream (one done first, then one running), with the hint deciding between a pack's episodes. */
export function taskOfStream(tasks: readonly Task[], s: Stream, hint?: Hint): Task | null {
  const key = s.infoHash?.toLowerCase();
  const mine = tasks.filter((x) => (key ? hashOf(x) === key && (s.fileIdx == null || holdsFile(x, s.fileIdx)) : !!s.url && x.source.url === s.url) && epDl(x).kind !== 'failed');
  if (!mine.length) return null;
  const sorted = mine.sort((a, b) => RANK[epDl(a).kind] - RANK[epDl(b).kind]);
  if (!key || s.fileIdx != null) return sorted[0];
  // (A whole torrent without a file named: the episode asked, else only when there is just one.)
  if (hint?.season != null && hint.episode != null) return sorted.find((x) => x.meta?.season === hint.season && x.meta?.episode === hint.episode) ?? null;
  if (hint?.episode != null) return sorted.find((x) => x.meta?.episode === hint.episode) ?? (sorted.length === 1 ? sorted[0] : null);
  return sorted.length === 1 ? sorted[0] : null;
}
/** A row's download state ('none' when it is not a task). */
export const streamDl = (tasks: readonly Task[], s: Stream, hint?: Hint): EpDl & { task?: Task } => { const x = taskOfStream(tasks, s, hint); return x ? { ...epDl(x), task: x } : epDl(null); };
/** The finished download of a stream, and which of its files to play (the stream's, the task's own, else its first video). */
export function completedFor(tasks: readonly Task[], s: Stream, hint?: Hint): { task: Task; fileIndex: number } | null {
  const x = taskOfStream(tasks, s, hint); if (!x || epDl(x).kind !== 'done') return null;
  const own = x.meta?.debrid ? undefined : s.fileIdx ?? x.meta?.fileIdx;
  const fileIndex = own != null && x.files.some((f) => f.index === own) ? own : (x.files.find((f) => f.priority > 0 && /\.(mkv|mp4|m4v|webm|avi|mov|ts|m2ts)$/i.test(f.path)) ?? x.files[0])?.index ?? 0;
  return { task: x, fileIndex };
}
